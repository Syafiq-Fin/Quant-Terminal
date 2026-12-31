// What the symbol search offers, and in what order. No screen code here, so it can be tested alone.
const NAMES = {
  BTC: "Bitcoin", ETH: "Ethereum", SOL: "Solana", BNB: "BNB", XRP: "XRP Ripple", DOGE: "Dogecoin", ADA: "Cardano",
  AVAX: "Avalanche", LINK: "Chainlink", DOT: "Polkadot", TRX: "Tron", LTC: "Litecoin", BCH: "Bitcoin Cash", SHIB: "Shiba Inu",
  PEPE: "Pepe", TON: "Toncoin", UNI: "Uniswap", ATOM: "Cosmos", NEAR: "Near", APT: "Aptos", ARB: "Arbitrum", OP: "Optimism",
  SUI: "Sui", XLM: "Stellar", HBAR: "Hedera", ICP: "Internet Computer", FIL: "Filecoin", INJ: "Injective", XMR: "Monero",
  ZEC: "Zcash", HYPE: "Hyperliquid", AAVE: "Aave",
};
export const POPULAR = [
  "BINANCE:BTCUSDT", "BINANCE:ETHUSDT", "BINANCE:SOLUSDT", "BINANCE:BNBUSDT", "BINANCE:XRPUSDT", "BINANCE:DOGEUSDT",
  "FX:XAUUSD", "FX:EURUSD", "FX:GBPUSD", "FX:USDJPY", "BINANCE:BTCUSDT.P", "BINANCE:ETHUSDT.P",
];
export const KINDS = [["all", "All"], ["spot", "Crypto"], ["perp", "Futures"], ["forex", "Forex"], ["metal", "Metals"], ["synthetic", "Synthetics"]];

export function cryptoRow(symbol, base, quote, perp) {
  return {
    symbol, base, quote, kind: perp ? "perp" : "spot",
    name: `${NAMES[base] ? `${NAMES[base]} · ` : ""}${base} / ${quote}${perp ? " perpetual" : ""}`,
    type: perp ? "futures" : "crypto", exchange: "Binance",
  };
}

const QUOTE_RANK = { USDT: 0, USD: 0, USDC: 1, FDUSD: 2, BTC: 3, ETH: 4 };
const tickerOf = (symbol) => symbol.slice(symbol.indexOf(":") + 1);
const clean = (s) => String(s || "").toUpperCase().replace(/[\s/\-]/g, "");

// How well a row matches: lower is better, null is no match.
function score(r, q) {
  const t = clean(tickerOf(r.symbol)), base = r.base || t, name = r.name.toUpperCase();
  if (t === q) return 0;
  if (base === q) return 1;
  if (base.startsWith(q)) return 2;
  if (t.startsWith(q)) return 3;
  if (name.split(/[^A-Z0-9]+/).some((w) => w.startsWith(q))) return 4;
  return q.length > 1 && (t.includes(q) || clean(name).includes(q)) ? 5 : null;
}

// Every row matching `query` in `kind`, best first. With no query: popular ones first, then by volume.
export function rank(rows, query, kind = "all", volumes = new Map()) {
  const q = clean(query).replace(/^[A-Z]+:/, "");
  const popular = new Map(POPULAR.map((s, i) => [s, i]));
  const hits = [];
  for (const r of rows) {
    if (kind !== "all" && r.kind !== kind) continue;
    const s = q ? score(r, q) : 0;
    if (s === null) continue;
    hits.push({ r, s, p: popular.get(r.symbol) ?? 99, quote: QUOTE_RANK[r.quote] ?? 9, v: volumes.get(r.symbol.replace(/\.P$/, "")) || 0 });
  }
  hits.sort((a, b) =>
    a.s - b.s || a.quote - b.quote || a.p - b.p || b.v - a.v ||
    a.r.symbol.length - b.r.symbol.length || a.r.symbol.localeCompare(b.r.symbol));
  return hits.map((h) => h.r);
}
