// Funding rates and open interest of crypto perpetual futures, from Binance's and Bybit's public
// APIs (no account). A spot chart (BTCUSDT, COINBASE:BTC-USD) gets its coin's USDT perpetual.
//
// Binance only keeps 30 days of open interest, so charts of 1h and up read it from Bybit, which
// keeps years. Each series names the exchange it came from: the two exchanges' amounts differ.
import { getJson, cached, resolve, kindOf, perpSymbols } from "./providers.js";
import { parseTf } from "../lib/series.js";
import { FUTURES_IDS, withFutures } from "../lib/futures.js";

const OFFLINE = undefined === "1";
const FAPI = "https://fapi.binance.com";
const BYBIT = "https://api.bybit.com/v5/market";
const DAY = 86400;
const MAX_PAGES = 15;
const bad = (message) => Object.assign(new Error(message), { status: 400 });
const now = () => Math.floor(Date.now() / 1000);

// The perpetual behind a chart's symbol: { pair, mult, bybit }. Some cheap coins trade as 1000 coins
// per contract (1000PEPEUSDT), so a spot chart's coin amounts are multiplied by `mult`.
export function perpFor(id, perps = new Set()) {
  const [exchange, t] = id.split(":");
  const none = () => bad("Only crypto coins have funding and open interest");
  if (exchange === "SPREAD" || kindOf(id) !== "crypto") throw none();
  if (t.endsWith(".P")) return { pair: t.slice(0, -2), mult: 1, bybit: exchange === "BYBIT" };
  const m = /^([A-Z0-9]+?)-?(USDT|USDC|FDUSD|USD)$/.exec(t);
  if (!m) throw none();
  const base = { XBT: "BTC", XDG: "DOGE" }[m[1]] || m[1];
  const pair = `${base}USDT`;
  if (!perps.has(pair) && perps.has(`1000${pair}`)) return { pair: `1000${pair}`, mult: 1000, bybit: false };
  return { pair, mult: 1, bybit: false };
}

async function bybit(path) {
  const j = await getJson(BYBIT + path);
  if (j.retCode) throw new Error(`Bybit: ${j.retMsg}`);
  return j.result?.list || [];
}

// Points are [time in seconds, value], oldest first, one per time.
const tidy = (points) =>
  [...new Map(points.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))).entries()].sort((a, b) => a[0] - b[0]);

// Funding pages run backwards from now, because how often a coin pays (1h, 4h, 8h) varies.
async function fundingPages(from, page) {
  let out = [], end = now() * 1000;
  for (let k = 0; k < MAX_PAGES; k++) {
    const rows = await page(end);
    if (!rows.length) break;
    out = out.concat(rows);
    const oldest = Math.min(...rows.map((r) => r[0]));
    if (oldest <= from) break;
    end = oldest * 1000 - 1;
  }
  return tidy(out);
}
// Binance stamps payments a few ms late; whole seconds put them back on the hour.
const sec = (ms) => Math.floor(Number(ms) / 1000);
const FUNDING = {
  Binance: (pair, from) =>
    fundingPages(from, async (end) =>
      (await getJson(`${FAPI}/fapi/v1/fundingRate?symbol=${encodeURIComponent(pair)}&endTime=${end}&limit=1000`)).map((r) => [sec(r.fundingTime), +r.fundingRate]),
    ),
  Bybit: (pair, from) =>
    fundingPages(from, async (end) =>
      (await bybit(`/funding/history?category=linear&symbol=${encodeURIComponent(pair)}&endTime=${end}&limit=200`)).map((r) => [sec(r.fundingRateTimestamp), +r.fundingRate]),
    ),
};

// Bybit's openInterest adds up both sides of every trade; singleOpenInterest counts each once, as Binance does.
const bybitOi = (r) => [sec(r.timestamp), r.singleOpenInterest ? +r.singleOpenInterest : +r.openInterest / 2];
const OI = {
  Binance: {
    periods: { 300: "5m", 900: "15m", 1800: "30m", 3600: "1h", 7200: "2h", 14400: "4h", 21600: "6h", 43200: "12h", 86400: "1d" },
    size: 500,
    oldest: () => now() - 29 * DAY,
    page: async (pair, period, a, b, n) =>
      (await getJson(`${FAPI}/futures/data/openInterestHist?symbol=${encodeURIComponent(pair)}&period=${period}&limit=${n}${a ? `&startTime=${a * 1000}&endTime=${b * 1000}` : ""}`)).map((r) => [sec(r.timestamp), +r.sumOpenInterest]),
  },
  Bybit: {
    periods: { 300: "5min", 900: "15min", 1800: "30min", 3600: "1h", 14400: "4h", 86400: "1d" },
    size: 200,
    oldest: () => 0,
    page: async (pair, period, a, b, n) =>
      (await bybit(`/open-interest?category=linear&symbol=${encodeURIComponent(pair)}&intervalTime=${period}&limit=${n}${a ? `&startTime=${a * 1000}&endTime=${b * 1000}` : ""}`)).map(bybitOi),
  },
};
async function oiRange(src, pair, step, from) {
  const s = OI[src], period = s.periods[step], end = now();
  const span = (s.size - 1) * step;
  const start = Math.max(from, s.oldest(), end - MAX_PAGES * span);
  const windows = [];
  for (let b = end; b > start; b -= span) windows.push([Math.max(start, b - span), b]);
  let out = [];
  for (let i = 0; i < windows.length; i += 5)
    out = out.concat(...(await Promise.all(windows.slice(i, i + 5).map(([a, b]) => s.page(pair, period, a, b, s.size)))));
  return tidy(out);
}

// Full history once, then only the newest part on each refresh.
const store = new Map();
async function history(key, from, fetchFrom) {
  const have = store.get(key);
  const full = !have || from < have.from || !have.points.length;
  const fresh = await fetchFrom(full ? from : have.points.at(-1)[0] - 1);
  const points = full ? fresh : tidy([...have.points, ...fresh]);
  store.delete(key);
  store.set(key, { from: full ? from : have.from, points });
  if (store.size > 60) store.delete(store.keys().next().value);
  return points;
}

async function firstOf(order, what, fn) {
  let err;
  for (const source of order) {
    try {
      const points = await fn(source);
      if (points.length) return { source, points };
    } catch (e) {
      err = e;
    }
  }
  return { source: null, points: [], error: `No ${what} for this coin right now${err ? ` (${err.message})` : ""}` };
}

// { pair, funding: { source, points, error? }, oi: { source, points, error? } }. Funding points are
// fractions (0.0001 = 0.01%), open interest points are coins.
export async function futuresData(rawSymbol, tf = "1D", from = 0) {
  let tfSec;
  try {
    tfSec = parseTf(tf).seconds;
  } catch (e) {
    throw bad(e.message);
  }
  const sym = await resolve(rawSymbol);
  const { pair, mult, bybit: onBybit } = perpFor(sym.id, await perpSymbols());
  from = Number(from) > 0 ? Number(from) : now() - 500 * tfSec;
  from = Math.max(Math.floor(from / DAY) * DAY, 1567296000); // Sep 2019: the first Binance perpetuals
  if (OFFLINE) return offline(pair, from);
  return cached(`futures:${pair}:${onBybit}:${mult}:${tf}:${from}`, 55e3, async () => {
    const other = (a) => (a === "Binance" ? ["Binance", "Bybit"] : ["Bybit", "Binance"]);
    const [funding, oi] = await Promise.all([
      firstOf(other(onBybit ? "Bybit" : "Binance"), "funding rate", (src) =>
        history(`funding:${src}:${pair}`, from, (f) => FUNDING[src](pair, f)),
      ),
      firstOf(other(onBybit || tfSec >= 3600 ? "Bybit" : "Binance"), "open interest", async (src) => {
        const steps = Object.keys(OI[src].periods).map(Number);
        const step = steps.filter((s) => s <= tfSec).at(-1) || steps[0];
        const points = await history(`oi:${src}:${pair}:${step}`, from, (f) => oiRange(src, pair, step, f));
        if (!points.length) return points;
        // Long periods only report when they finish, so the newest bar gets the latest 5-minute count.
        const latest = step > 300 ? await OI[src].page(pair, OI[src].periods[300], 0, 0, 1).catch(() => []) : [];
        return tidy([...points, ...latest]).map(([t, v]) => [t, v * mult]);
      }),
    ]);
    return { pair, funding, oi };
  });
}

// Made-up but steady numbers for the offline tests.
function offline(pair, from) {
  const funding = [], oi = [];
  for (let t = from, k = 0; t <= now(); t += 8 * 3600, k++) {
    funding.push([t, 0.0001 * Math.sin(k / 9)]);
    oi.push([t, 50000 + 5000 * Math.cos(k / 20)]);
  }
  return { pair, funding: { source: "fixture", points: funding }, oi: { source: "fixture", points: oi } };
}

// Bars ready for a rule set: with futures data attached when one of its indicators needs it.
export async function barsFor(symbol, tf, bars, indicators) {
  if (!bars.length || !Object.values(indicators || {}).some((s) => FUTURES_IDS.includes(s?.id))) return bars;
  return withFutures(bars, await futuresData(symbol, tf, bars[0].time));
}
