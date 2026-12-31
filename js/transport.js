// The GitHub version's public/js/transport.js. There is no server: this answers the screen's
// requests right here, with the same price, scan and alert code the full app runs on the server.
import "../server/env.js";
import * as data from "../server/providers.js";
import * as info from "../server/market-info.js";
import * as alerts from "../server/alerts.js";
import * as store from "../server/store.js";
import { futuresData } from "../server/futures.js";
import { scan } from "../server/scan.js";
import { BUILT_IN } from "../custom/list.js";
import { cryptoRow } from "./symbol-catalog.js";

export const WEB = true;

const FIRST_STATE = {
  watchlists: {
    Main: ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "DOGEUSDT"].map((t) => `BINANCE:${t}`).concat("FX:EURUSD", "FX:XAUUSD"),
  },
};

// ---------- your own indicators: their code is kept in this browser ----------
const mine = () => store.read("custom", {});
const asFile = (code) => URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
export const customUrl = (file, v) => {
  const code = mine()[file];
  return code === undefined ? new URL(`../custom/${encodeURIComponent(file)}?v=${v}`, import.meta.url).href : asFile(code);
};
const listCustom = () =>
  [...new Set([...BUILT_IN, ...Object.keys(mine())])].map((file) => ({ file, id: `custom:${file.replace(/\.js$/, "")}`, mtime: 1, error: null }));
async function saveCustom({ name, code }) {
  code = String(code || "");
  if (!/export\s+default/.test(code))
    throw new Error("The code must `export default { name, calc(bars, params, ta) { ... } }`. Start from the template (New indicator). TradingView's Pine Script has to be converted first.");
  const url = asFile(code);
  try {
    const def = (await import(url)).default;
    if (typeof def?.calc !== "function") throw new Error("The indicator needs a calc(bars, params, ta) function.");
  } finally {
    URL.revokeObjectURL(url);
  }
  const file = `${String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "indicator"}.js`;
  store.write("custom", { ...mine(), [file]: code });
  return { ok: true, file, id: `custom:${file.replace(/\.js$/, "")}` };
}
function removeCustom(file) {
  const left = mine();
  if (!(file in left)) throw new Error("This one comes with the website, so it can't be deleted. Just don't add it to your chart.");
  delete left[file];
  store.write("custom", left);
  return { ok: true };
}

// Only what this version can chart: crypto, and the forex and metals Deriv publishes.
async function search(q) {
  const [rows, deriv] = await Promise.all([data.search(q), data.derivSymbols()]);
  return rows.filter(({ symbol }) => {
    const [ex, t] = symbol.split(":");
    return data.kindOf(symbol) === "crypto" || ex === "DERIV" || (ex === "FX" && (!deriv.size || deriv.has(`FRX${t}`)));
  });
}

// Everything this version can chart, for the search list. Coins only on other exchanges come from search().
async function catalog() {
  const [bin, perps, deriv] = await Promise.all([data.binanceSymbolMap(), data.perpSymbols().catch(() => new Set()), data.derivSymbols()]);
  const rows = [];
  for (const [t, s] of bin) rows.push(cryptoRow(`BINANCE:${t}`, s.base, s.quote));
  for (const t of perps) {
    const m = /^([A-Z0-9]+?)(USDT|USDC)$/.exec(t);
    if (m) rows.push(cryptoRow(`BINANCE:${t}.P`, m[1], m[2], true));
  }
  const FX = ["EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "USDCHF", "NZDUSD", "EURGBP", "EURJPY", "GBPJPY", "AUDJPY", "EURAUD", "EURCHF", "GBPAUD", "EURCAD", "GBPCHF", "AUDCAD", "AUDNZD", "CADJPY", "CHFJPY", "NZDJPY", "GBPCAD", "GBPNZD", "EURNZD", "AUDCHF"];
  const pairs = new Set([...FX, ...[...deriv.keys()].filter((t) => /^FRX[A-Z]{6}$/.test(t) && !/^FRXX/.test(t)).map((t) => t.slice(3))]);
  for (const t of pairs)
    if (!deriv.size || deriv.has(`FRX${t}`))
      rows.push({ symbol: `FX:${t}`, base: t.slice(0, 3), quote: t.slice(3), kind: "forex", name: `${t.slice(0, 3)} / ${t.slice(3)}`, type: "forex", exchange: "FX" });
  for (const [t, name] of [["XAUUSD", "Gold"], ["XAGUSD", "Silver"], ["XPTUSD", "Platinum"], ["XPDUSD", "Palladium"]])
    if (!deriv.size || deriv.has(`FRX${t}`))
      rows.push({ symbol: `FX:${t}`, base: t.slice(0, 3), quote: "USD", kind: "metal", name, type: "commodity", exchange: "FX" });
  for (const [t, d] of deriv)
    if (d.market === "synthetic_index")
      rows.push({ symbol: `DERIV:${t}`, kind: "synthetic", name: d.name, type: "synthetic index", exchange: "Deriv" });
  return rows;
}

async function webhookTest({ url }) {
  alerts.checkWebhook(url);
  const text = "Syafiq test alert";
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, content: text }) });
  return { ok: r.ok, status: r.status };
}

const ROUTES = {
  "GET /api/me": () => ({ online: false }),
  "GET /api/health": () => ({ ok: true, providers: data.health }),
  "GET /api/state": () => store.read("state", null) || structuredClone(FIRST_STATE),
  "PUT /api/state": (q, body) => {
    store.write("state", { ...store.read("state", {}), ...body });
    return { ok: true };
  },
  "GET /api/resolve": (q) => data.resolve(q.symbol),
  "GET /api/search": (q) => search(q.q),
  "GET /api/catalog": catalog,
  "GET /api/spread": (q) => data.getSpread(q.symbol),
  "GET /api/candles": (q) => data.getCandles(q.symbol, q.tf, q.limit),
  "GET /api/futures": (q) => futuresData(q.symbol, q.tf, q.from),
  "GET /api/quotes": (q) => data.getQuotes(q.symbols.split(",").filter(Boolean).slice(0, 200)),
  "GET /api/screener": () => data.cryptoScreener(),
  "POST /api/scan": (q, body) => scan(body),
  "GET /api/financials": (q) => info.financials(q.symbol, q.frequency),
  "GET /api/alerts": () => alerts.list(),
  "POST /api/alerts": (q, body) => alerts.add(body),
  "GET /api/alerts/log": () => alerts.history(),
  "POST /api/webhook-test": (q, body) => webhookTest(body),
  "GET /api/custom": listCustom,
  "POST /api/custom": (q, body) => saveCustom(body),
};

export async function request(method, url, body) {
  const u = new URL(url, "http://here");
  const q = Object.fromEntries(u.searchParams);
  const sent = body === undefined ? undefined : JSON.parse(JSON.stringify(body));
  const route = ROUTES[`${method} ${u.pathname}`];
  let out;
  if (route) out = await route(q, sent);
  else {
    const [, , group, id] = u.pathname.split("/").map(decodeURIComponent);
    if (group === "alerts" && id && method === "DELETE") out = (alerts.remove(id), { ok: true });
    else if (group === "alerts" && id && method === "PATCH") out = alerts.update(id, sent);
    else if (group === "custom" && id && method === "DELETE") out = removeCustom(id);
    else throw new Error("This part needs the full app.");
  }
  // A copy, as if it had come over the network: the caches keep their own.
  return structuredClone(out);
}

// Alerts are checked while the page is open. With several tabs open, one of them does it.
export function onAlert(fn) {
  alerts.onFire(fn);
  addEventListener("storage", (e) => {
    if (e.key === "qt-alerts" || e.key === "qt-alert-log") alerts.reload();
  });
  if (navigator.locks) navigator.locks.request("qt-alerts", () => (alerts.start(), new Promise(() => {})));
  else alerts.start();
}
