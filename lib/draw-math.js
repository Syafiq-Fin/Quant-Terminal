// The maths behind drawn lines, shared by the chart and by alerts.
// Along time a line is measured in candles; along price it is straight either in the price itself
// (arithmetic: the same amount each candle) or in its logarithm (log: the same % each candle).

// Where time `t` falls in a list of candle times, as a candle number (can be fractional, or past either end).
export function logicalIn(times, t, step) {
  const n = times.length;
  if (!n) return null;
  if (t <= times[0]) return (t - times[0]) / step;
  if (t >= times[n - 1]) return n - 1 + (t - times[n - 1]) / step;
  let lo = 0,
    hi = n - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (times[m] <= t) lo = m;
    else hi = m;
  }
  return lo + (t - times[lo]) / (times[hi] - times[lo]);
}

export const toV = (p, math) => (math === "log" ? Math.log(p) : p);
export const fromV = (v, math) => (math === "log" ? Math.exp(v) : v);

// Price at candle `i` on the line through (i1, p1) and (i2, p2).
export function priceAt(i1, p1, i2, p2, i, math) {
  if (i2 === i1) return p1;
  const v1 = toV(p1, math);
  return fromV(v1 + ((toV(p2, math) - v1) * (i - i1)) / (i2 - i1), math);
}

// Fib level `r`, where 0 is the end price b and 1 is the start price a.
export const fibPrice = (a, b, r, math) => (math === "log" ? b * (a / b) ** r : b + (a - b) * r);

// A drawing keeps the maths it was drawn with; "chart" (and older drawings) follows the chart's scale.
export const mathFor = (drawing, chartMath) => (drawing.math === "arith" || drawing.math === "log" ? drawing.math : chartMath);

// Average % change per candle from price a to price b.
export const perCandle = (a, b, candles) => (candles && a > 0 && b > 0 ? ((b / a) ** (1 / Math.abs(candles)) - 1) * 100 : null);
