// More crypto exchanges, used when Binance doesn't answer (it's blocked in some countries), and
// for symbols that name one: OKX:BTCUSDT, MEXC:BTCUSDT. Public market data, no keys.
// MEXC and KuCoin don't let web pages read them, so the GitHub version (web/) skips those two.
import { getJson, cached } from "./providers.js";
import { parseTf, nativeBase, resample, MAX_BARS } from "../lib/series.js";

const enc = encodeURIComponent;
const ok = (good, name, message) => {
  if (!good) throw new Error(`${name}: ${message || "no answer"}`);
};
const bar = (t, o, h, l, c, v) => ({ time: t, open: +o, high: +h, low: +l, close: +c, volume: +v });
const ms = (k) => bar(+k[0] / 1000, k[1], k[2], k[3], k[4], k[5]); // [ms, o, h, l, c, v]
const same = (...names) => Object.fromEntries(names.map((n) => [n, n]));
const quoted = (s) => /^(.+?)[-_]?(USDT|USDC|USDE|USD|EUR|BTC|ETH|BRL|TRY)$/.exec(s);

// pair: how the exchange writes it. page(pair, interval, n, endMs): one page of candles ending
// at endMs (null = now), in any order. tickers(): [pair, price, change %, quote volume, high, low].
const OKX_BARS = { ...same("1m", "3m", "5m", "15m", "30m"), "1h": "1H", "2h": "2H", "4h": "4H", "6h": "6Hutc", "12h": "12Hutc", "1D": "1Dutc", "1W": "1Wutc", "1M": "1Mutc" };
const BITGET_UTC = { "6h": "6Hutc", "12h": "12Hutc", "1D": "1Dutc", "1W": "1Wutc", "1M": "1Mutc" };
const okx = async (inst, iv, n, end, volume) => {
  const j = await getJson(`https://www.okx.com/api/v5/market/history-candles?instId=${enc(inst)}&bar=${iv}&limit=${n}${end ? `&after=${end + 1}` : ""}`);
  ok(j.code === "0", "OKX", j.msg);
  return j.data.map((k) => bar(+k[0] / 1000, k[1], k[2], k[3], k[4], k[volume]));
};
const bitget = async (kind, pair, iv, n, end, extra = "") => {
  // the plain endpoint has the forming candle, the history one everything older
  const j = await getJson(`https://api.bitget.com/api/v2/${kind}/market/${end ? "history-candles" : "candles"}?symbol=${enc(pair)}${extra}&granularity=${iv}&limit=${n}${end ? `&endTime=${end + 1}` : ""}`);
  ok(j.code === "00000", "Bitget", j.msg);
  return j.data.map(ms);
};

export const SPOT = {
  BYBIT: {
    name: "Bybit", pair: (b, q) => b + q, size: 1000,
    bars: { "1m": "1", "3m": "3", "5m": "5", "15m": "15", "30m": "30", "1h": "60", "2h": "120", "4h": "240", "6h": "360", "12h": "720", "1D": "D", "1W": "W", "1M": "M" },
    async page(pair, iv, n, end) {
      const j = await getJson(`https://api.bybit.com/v5/market/kline?category=spot&symbol=${enc(pair)}&interval=${iv}&limit=${n}${end ? `&end=${end}` : ""}`);
      ok(!j.retCode, "Bybit", j.retMsg);
      return j.result.list.map(ms);
    },
    async tickers() {
      const j = await getJson("https://api.bybit.com/v5/market/tickers?category=spot");
      ok(!j.retCode, "Bybit", j.retMsg);
      return j.result.list.map((r) => [r.symbol, r.lastPrice, r.price24hPcnt * 100, r.turnover24h, r.highPrice24h, r.lowPrice24h]);
    },
  },
  OKX: {
    name: "OKX", pair: (b, q) => `${b}-${q}`, size: 300, bars: OKX_BARS,
    page: (pair, iv, n, end) => okx(pair, iv, n, end, 5),
    async tickers() {
      const j = await getJson("https://www.okx.com/api/v5/market/tickers?instType=SPOT");
      ok(j.code === "0", "OKX", j.msg);
      return j.data.map((r) => [r.instId, r.last, (r.last / r.open24h - 1) * 100, r.volCcy24h, r.high24h, r.low24h]);
    },
  },
  BITGET: {
    name: "Bitget", pair: (b, q) => b + q, size: 200,
    bars: { "1m": "1min", "5m": "5min", "15m": "15min", "30m": "30min", "1h": "1h", "4h": "4h", ...BITGET_UTC },
    page: (pair, iv, n, end) => bitget("spot", pair, iv, n, end),
    async tickers() {
      const j = await getJson("https://api.bitget.com/api/v2/spot/market/tickers");
      ok(j.code === "00000", "Bitget", j.msg);
      return j.data.map((r) => [r.symbol, r.lastPr, r.change24h * 100, r.quoteVolume, r.high24h, r.low24h]);
    },
  },
  GATE: {
    name: "Gate", pair: (b, q) => `${b}_${q}`, size: 1000,
    bars: { ...same("1m", "5m", "15m", "30m", "1h", "4h", "8h"), "1D": "1d" },
    page: async (pair, iv, n, end) =>
      (await getJson(`https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=${enc(pair)}&interval=${iv}&limit=${n}${end ? `&to=${Math.floor(end / 1000)}` : ""}`))
        .map((k) => bar(+k[0], k[5], k[3], k[4], k[2], k[6])),
    tickers: async () =>
      (await getJson("https://api.gateio.ws/api/v4/spot/tickers")).map((r) => [r.currency_pair, r.last, r.change_percentage, r.quote_volume, r.high_24h, r.low_24h]),
  },
  MEXC: {
    name: "MEXC", pair: (b, q) => b + q, size: 500, serverOnly: true,
    bars: { ...same("1m", "5m", "15m", "30m", "4h", "1W", "1M"), "1h": "60m", "1D": "1d" },
    // MEXC and KuCoin want the start of the page too
    page: async (pair, iv, n, end, step) =>
      (await getJson(`https://api.mexc.com/api/v3/klines?symbol=${enc(pair)}&interval=${iv}&limit=${n}${end ? `&startTime=${end + 1 - n * step * 1000}&endTime=${end}` : ""}`)).map(ms),
    tickers: async () =>
      (await getJson("https://api.mexc.com/api/v3/ticker/24hr")).map((r) => [r.symbol, r.lastPrice, r.priceChangePercent * 100, r.quoteVolume, r.highPrice, r.lowPrice]),
  },
  KUCOIN: {
    name: "KuCoin", pair: (b, q) => `${b}-${q}`, size: 1500, serverOnly: true,
    bars: { "1m": "1min", "3m": "3min", "5m": "5min", "15m": "15min", "30m": "30min", "1h": "1hour", "2h": "2hour", "4h": "4hour", "6h": "6hour", "8h": "8hour", "12h": "12hour", "1D": "1day" },
    async page(pair, iv, n, end, step) {
      const to = Math.floor((end ?? Date.now()) / 1000);
      const j = await getJson(`https://api.kucoin.com/api/v1/market/candles?type=${iv}&symbol=${enc(pair)}&startAt=${to - n * step}&endAt=${to + 1}`);
      ok(j.code === "200000", "KuCoin", j.msg);
      return j.data.map((k) => bar(+k[0], k[1], k[3], k[4], k[2], k[5]));
    },
    async tickers() {
      const j = await getJson("https://api.kucoin.com/api/v1/market/allTickers");
      ok(j.code === "200000", "KuCoin", j.msg);
      return j.data.ticker.map((r) => [r.symbol, r.last, r.changeRate * 100, r.volValue, r.high, r.low]);
    },
  },
};

// Perpetual futures behind Binance's and Bybit's.
export const PERP = {
  OKX: { name: "OKX", pair: (b, q) => `${b}-${q}-SWAP`, size: 300, bars: OKX_BARS, page: (pair, iv, n, end) => okx(pair, iv, n, end, 6) },
  BITGET: {
    name: "Bitget", pair: (b, q) => b + q, size: 200,
    bars: { ...same("1m", "3m", "5m", "15m", "30m"), "1h": "1H", "4h": "4H", ...BITGET_UTC },
    page: (pair, iv, n, end) => bitget("mix", pair, iv, n, end, "&productType=usdt-futures"),
  },
};

export async function exchangeCandles(ex, base, quote, tf, limit) {
  const from = nativeBase(tf, Object.keys(ex.bars));
  if (!from) throw new Error(`${ex.name} can't build a ${tf} chart`);
  const ratio = Math.max(1, Math.round(parseTf(tf).seconds / parseTf(from).seconds));
  const want = Math.min(limit * ratio + ratio, MAX_BARS);
  const pair = ex.pair(base, quote);
  const step = parseTf(from).seconds;
  let out = [], end = null, pages = 0;
  while (out.length < want) {
    const n = Math.min(ex.size, Math.max(5, want - out.length));
    const rows = (await ex.page(pair, ex.bars[from], n, end, step))
      .filter((b) => b.close > 0 && (!out.length || b.time < out[0].time))
      .sort((a, b) => a.time - b.time);
    if (!rows.length) break;
    out = rows.concat(out);
    end = rows[0].time * 1000 - 1;
    // Some send far fewer bars than asked, so only an empty page means the start of the history.
    if (++pages >= 60) break;
  }
  return from === tf ? out.slice(-limit) : resample(out, tf).slice(-limit);
}

// Every coin's price from the first backup exchange that answers:
// Map "BTCUSDT" -> { base, quote, price, changePct, volume, high, low }.
export const backupTickers = (web, ttl = 10e3) =>
  cached(`backup:tickers:${ttl}`, ttl, async () => {
    let last;
    for (const ex of Object.values(SPOT)) {
      if (web && ex.serverOnly) continue;
      try {
        const out = new Map();
        for (const [pair, price, changePct, volume, high, low] of await ex.tickers()) {
          const m = quoted(pair);
          if (m && +price > 0) out.set(m[1] + m[2], { base: m[1], quote: m[2], price: +price, changePct: +changePct || 0, volume: +volume || 0, high: +high, low: +low });
        }
        if (out.size) return out;
      } catch (e) { last = e; }
    }
    throw last || new Error("No backup exchange answered");
  });
