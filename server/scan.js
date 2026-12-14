// The screener's technical filter: which of these symbols pass every rule on their latest bar.
import { getCandles } from "./providers.js";
import { barsFor } from "./futures.js";
import { conditionFn } from "../lib/backtest.js";

export async function mapLimit(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k], k);
      }
    }),
  );
  return out;
}

export function scan(body) {
  if (!Array.isArray(body.symbols) || !Array.isArray(body.rules ?? []))
    throw Object.assign(new Error("Send { symbols: [...], rules: [...] }"), { status: 400 });
  const tf = body.tf || "1D";
  return mapLimit(body.symbols.slice(0, 150), 4, async (symbol) => {
    try {
      const { candles } = await getCandles(symbol, tf, 400);
      const make = conditionFn(await barsFor(symbol, tf, candles, body.indicators), body.indicators || {});
      const i = candles.length - 1;
      const passes = (body.rules || []).map((r) => make(r)(i));
      return { symbol, pass: passes.every(Boolean), passes, close: candles[i].close };
    } catch (e) {
      return { symbol, error: e.message };
    }
  });
}
