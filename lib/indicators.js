// Technical indicators. Pure functions, no dependencies. Runs in the browser and in Node.
// Formulas follow the Pine Script reference (ta.* functions) so values line up with
// TradingView's built-ins: RMA-based RSI/ATR/ADX, SMA-seeded EMA, population stdev.
// Every series is a plain array the same length as the bars; missing values are NaN.

import { sessionEvents } from "./sessions.js";
import { fundingOnBars, oiOnBars } from "./futures.js";
import { parseTf, resample, bucketStart, barClose } from "./series.js";

const N = NaN;
const isNum = (v) => typeof v === "number" && !Number.isNaN(v);

// ---------- sources ----------
export function source(bars, name = "close") {
  switch (name) {
    case "open":
      return bars.map((b) => b.open);
    case "high":
      return bars.map((b) => b.high);
    case "low":
      return bars.map((b) => b.low);
    case "volume":
      return bars.map((b) => b.volume ?? 0);
    case "hl2":
      return bars.map((b) => (b.high + b.low) / 2);
    case "hlc3":
      return bars.map((b) => (b.high + b.low + b.close) / 3);
    case "ohlc4":
      return bars.map((b) => (b.open + b.high + b.low + b.close) / 4);
    case "hlcc4":
      return bars.map((b) => (b.high + b.low + 2 * b.close) / 4);
    default:
      return bars.map((b) => b.close);
  }
}

// ---------- building blocks (ta.*) ----------
export function change(src, n = 1) {
  return src.map((v, i) => (i >= n ? v - src[i - n] : N));
}

export function sum(src, n) {
  const out = new Array(src.length).fill(N);
  let s = 0,
    valid = 0;
  for (let i = 0; i < src.length; i++) {
    if (isNum(src[i])) {
      s += src[i];
      valid++;
    }
    if (i >= n && isNum(src[i - n])) {
      s -= src[i - n];
      valid--;
    }
    if (i >= n - 1 && valid === n) out[i] = s;
  }
  return out;
}

export function sma(src, n) {
  return sum(src, n).map((v) => v / n);
}

// Shared core for EMA and RMA: seeded with the SMA of the first n valid values, as Pine does.
function smoothed(src, n, alpha) {
  const out = new Array(src.length).fill(N);
  let prev = N,
    seedSum = 0,
    seedCount = 0;
  for (let i = 0; i < src.length; i++) {
    const v = src[i];
    if (!isNum(v)) {
      continue;
    }
    if (!isNum(prev)) {
      seedSum += v;
      seedCount++;
      if (seedCount === n) {
        prev = seedSum / n;
        out[i] = prev;
      }
      continue;
    }
    prev = alpha * v + (1 - alpha) * prev;
    out[i] = prev;
  }
  return out;
}

export const ema = (src, n) => smoothed(src, n, 2 / (n + 1));
export const rma = (src, n) => smoothed(src, n, 1 / n);

export function wma(src, n) {
  const out = new Array(src.length).fill(N);
  const denom = (n * (n + 1)) / 2;
  for (let i = n - 1; i < src.length; i++) {
    let s = 0,
      ok = true;
    for (let j = 0; j < n; j++) {
      const v = src[i - j];
      if (!isNum(v)) {
        ok = false;
        break;
      }
      s += v * (n - j);
    }
    if (ok) out[i] = s / denom;
  }
  return out;
}

export function vwma(src, vol, n) {
  const pv = sma(
    src.map((v, i) => v * vol[i]),
    n,
  );
  const vv = sma(vol, n);
  return pv.map((v, i) => (vv[i] ? v / vv[i] : N));
}

export function hma(src, n) {
  const half = wma(src, Math.max(1, Math.floor(n / 2)));
  const full = wma(src, n);
  return wma(
    half.map((v, i) => 2 * v - full[i]),
    Math.max(1, Math.floor(Math.sqrt(n))),
  );
}

export function dema(src, n) {
  const e1 = ema(src, n),
    e2 = ema(e1, n);
  return e1.map((v, i) => 2 * v - e2[i]);
}

export function tema(src, n) {
  const e1 = ema(src, n),
    e2 = ema(e1, n),
    e3 = ema(e2, n);
  return e1.map((v, i) => 3 * (v - e2[i]) + e3[i]);
}

export function alma(src, n, offset = 0.85, sigma = 6) {
  const m = offset * (n - 1),
    s = n / sigma;
  const w = Array.from({ length: n }, (_, i) =>
    Math.exp(-((i - m) ** 2) / (2 * s * s)),
  );
  const norm = w.reduce((a, b) => a + b, 0);
  const out = new Array(src.length).fill(N);
  for (let t = n - 1; t < src.length; t++) {
    let acc = 0,
      ok = true;
    for (let i = 0; i < n; i++) {
      const v = src[t - (n - 1 - i)];
      if (!isNum(v)) {
        ok = false;
        break;
      }
      acc += v * w[i];
    }
    if (ok) out[t] = acc / norm;
  }
  return out;
}

export function linreg(src, n, offset = 0) {
  const out = new Array(src.length).fill(N);
  for (let t = n - 1; t < src.length; t++) {
    let sx = 0,
      sy = 0,
      sxy = 0,
      sxx = 0,
      ok = true;
    for (let i = 0; i < n; i++) {
      const y = src[t - n + 1 + i];
      if (!isNum(y)) {
        ok = false;
        break;
      }
      sx += i;
      sy += y;
      sxy += i * y;
      sxx += i * i;
    }
    if (!ok) continue;
    const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    const intercept = (sy - slope * sx) / n;
    out[t] = intercept + slope * (n - 1 - offset);
  }
  return out;
}

export function stdev(src, n) {
  const m = sma(src, n),
    m2 = sma(
      src.map((v) => v * v),
      n,
    );
  return m.map((v, i) => Math.sqrt(Math.max(0, m2[i] - v * v)));
}

// Mean absolute deviation (ta.dev), used by CCI.
export function dev(src, n) {
  const m = sma(src, n);
  return m.map((mean, i) => {
    if (!isNum(mean)) return N;
    let s = 0;
    for (let j = 0; j < n; j++) s += Math.abs(src[i - j] - mean);
    return s / n;
  });
}

export function highest(src, n) {
  const out = new Array(src.length).fill(N);
  for (let i = n - 1; i < src.length; i++) {
    let h = -Infinity;
    for (let j = 0; j < n; j++) if (src[i - j] > h) h = src[i - j];
    out[i] = h;
  }
  return out;
}

export function lowest(src, n) {
  const out = new Array(src.length).fill(N);
  for (let i = n - 1; i < src.length; i++) {
    let l = Infinity;
    for (let j = 0; j < n; j++) if (src[i - j] < l) l = src[i - j];
    out[i] = l;
  }
  return out;
}

// Offset (0 or negative) of the highest/lowest value within the last n bars, like ta.highestbars.
function extremeBars(src, n, cmp) {
  const out = new Array(src.length).fill(N);
  for (let i = n - 1; i < src.length; i++) {
    let best = src[i],
      off = 0;
    for (let j = 1; j < n; j++)
      if (cmp(src[i - j], best)) {
        best = src[i - j];
        off = -j;
      }
    out[i] = off;
  }
  return out;
}

export function tr(bars) {
  return bars.map((b, i) =>
    i === 0
      ? b.high - b.low
      : Math.max(
          b.high - b.low,
          Math.abs(b.high - bars[i - 1].close),
          Math.abs(b.low - bars[i - 1].close),
        ),
  );
}

export const atr = (bars, n = 14) => rma(tr(bars), n);

export function crossover(a, b) {
  return a.map((v, i) => i > 0 && v > val(b, i) && a[i - 1] <= val(b, i - 1));
}
export function crossunder(a, b) {
  return a.map((v, i) => i > 0 && v < val(b, i) && a[i - 1] >= val(b, i - 1));
}
const val = (x, i) => (Array.isArray(x) ? x[i] : x);

export function rsiOf(src, n = 14) {
  const ch = change(src);
  const up = rma(
    ch.map((v) => (isNum(v) ? Math.max(v, 0) : N)),
    n,
  );
  const dn = rma(
    ch.map((v) => (isNum(v) ? Math.max(-v, 0) : N)),
    n,
  );
  return up.map((u, i) => {
    const d = dn[i];
    if (!isNum(u) || !isNum(d)) return N;
    if (d === 0) return 100;
    if (u === 0) return 0;
    return 100 - 100 / (1 + u / d);
  });
}

function stochOf(src, high, low, n) {
  const hh = highest(high, n),
    ll = lowest(low, n);
  return src.map((v, i) =>
    hh[i] - ll[i] === 0 ? N : (100 * (v - ll[i])) / (hh[i] - ll[i]),
  );
}

function cum(src) {
  let s = 0;
  return src.map((v) => (s += isNum(v) ? v : 0));
}

function shiftForward(src, k) {
  // Value computed at bar i is drawn at bar i + k (k may be negative).
  const out = new Array(src.length + Math.max(0, k)).fill(N);
  src.forEach((v, i) => {
    if (i + k >= 0) out[i + k] = v;
  });
  return out;
}

// highest/lowest skip a NaN inside their window; Pine gives na until the whole window is real.
function whole(out, src, n) {
  return out.map((v, i) => {
    for (let j = 0; j < n; j++) if (!isNum(src[i - j])) return N;
    return v;
  });
}

// Pearson correlation of two equal-length arrays (ta.correlation). NaN when either one is flat.
function pearson(x, y) {
  const n = x.length;
  let sx = 0,
    sy = 0;
  for (let i = 0; i < n; i++) {
    sx += x[i];
    sy += y[i];
  }
  const mx = sx / n,
    my = sy / n;
  let sxy = 0,
    sxx = 0,
    syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : N;
}

// Ranks 1..n from lowest to highest; tied values share the average of the ranks they span.
function avgRanks(v) {
  return v.map((a) => {
    let less = 0,
      eq = 0;
    for (const b of v) {
      if (b < a) less++;
      else if (b === a) eq++;
    }
    return less + (eq + 1) / 2;
  });
}

// Share of the n values before this one that are lower or equal, in percent (ta.percentrank).
function percentRank(src, n) {
  return src.map((v, i) => {
    if (i < n || !isNum(v)) return N;
    let less = 0;
    for (let j = 1; j <= n; j++) {
      if (!isNum(src[i - j])) return N;
      if (src[i - j] <= v) less++;
    }
    return (100 * less) / n;
  });
}

// Consecutive-close streak: +1, +2, ... on up closes, -1, -2, ... on down closes, 0 when unchanged.
function updownStreak(src) {
  let ud = 0;
  return src.map((v, i) => {
    if (i === 0 || v === src[i - 1]) ud = 0;
    else if (v > src[i - 1]) ud = ud <= 0 ? 1 : ud + 1;
    else ud = ud >= 0 ? -1 : ud - 1;
    return ud;
  });
}

// ta.swma: weights 1, 2, 2, 1 over the last four values.
function swma(src) {
  return src.map((_, i) =>
    i >= 3 ? (src[i - 3] + 2 * src[i - 2] + 2 * src[i - 1] + src[i]) / 6 : N,
  );
}

// Period key used by VWAP resets and pivot points. Times are UTC seconds.
export function periodKey(t, period) {
  const d = new Date(t * 1000);
  if (period === "day")
    return `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`;
  if (period === "month") return `${d.getUTCFullYear()}-${d.getUTCMonth()}`;
  if (period === "year") return `${d.getUTCFullYear()}`;
  // ISO week, Monday start
  const day = Math.floor(t / 86400);
  return `w${Math.floor((day + 3) / 7)}`;
}

// Break the line at a new period only when the last one had more than one bar. On a daily or
// longer chart with a daily anchor every bar is its own period, and breaking each one hid the line.
function sessionBreak(key, start, i) {
  return key !== null && i - start > 1;
}

// ---------- candle patterns ----------
export function candlePatterns(bars) {
  const markers = [];
  for (let i = 2; i < bars.length; i++) {
    const b = bars[i],
      p = bars[i - 1],
      pp = bars[i - 2];
    const body = Math.abs(b.close - b.open),
      range = b.high - b.low || 1e-12;
    const upper = b.high - Math.max(b.open, b.close),
      lower = Math.min(b.open, b.close) - b.low;
    const pBody = Math.abs(p.close - p.open);
    const bull = b.close > b.open,
      pBull = p.close > p.open;
    let name = null,
      up = true;
    if (
      !pBull &&
      bull &&
      b.open <= p.close &&
      b.close >= p.open &&
      body > pBody
    )
      name = "Engulfing";
    else if (
      pBull &&
      !bull &&
      b.open >= p.close &&
      b.close <= p.open &&
      body > pBody
    ) {
      name = "Engulfing";
      up = false;
    } else if (lower >= 2 * body && upper <= body * 0.5 && body / range < 0.35)
      name = "Hammer";
    else if (upper >= 2 * body && lower <= body * 0.5 && body / range < 0.35) {
      name = "Star";
      up = false;
    } else if (
      pp.close < pp.open &&
      Math.abs(p.close - p.open) / (p.high - p.low || 1) < 0.3 &&
      bull &&
      b.close > (pp.open + pp.close) / 2
    )
      name = "Star";
    else if (
      pp.close > pp.open &&
      Math.abs(p.close - p.open) / (p.high - p.low || 1) < 0.3 &&
      !bull &&
      b.close < (pp.open + pp.close) / 2
    ) {
      name = "Star";
      up = false;
    }
    if (name) {
      markers.push({
        time: b.time,
        position: up === false ? "aboveBar" : "belowBar",
        shape: up === null ? "circle" : up ? "arrowUp" : "arrowDown",
        color: up === null ? "#9598a1" : up ? "#26a69a" : "#ef5350",
        text: name,
      });
    }
  }
  return markers;
}

// Pivot highs and lows like ta.pivothigh / ta.pivotlow: a bar is a pivot once `right` later bars have closed and
// nothing in its window of left + right + 1 bars beats it. Ties go to the earlier bar: the pivot must be strictly
// beyond the `left` bars before it and at least level with the `right` bars after it. The label sits on the pivot
// bar itself and shows its price.
function pivotMarkers(bars, left, right) {
  const markers = [];
  for (let c = left; c + right < bars.length; c++) {
    const b = bars[c];
    let isHigh = true,
      isLow = true;
    for (let j = 1; j <= left; j++) {
      if (bars[c - j].high >= b.high) isHigh = false;
      if (bars[c - j].low <= b.low) isLow = false;
    }
    for (let j = 1; j <= right; j++) {
      if (bars[c + j].high > b.high) isHigh = false;
      if (bars[c + j].low < b.low) isLow = false;
    }
    if (isHigh)
      markers.push({
        time: b.time,
        position: "aboveBar",
        shape: "circle",
        color: "#ef5350",
        text: String(b.high),
      });
    if (isLow)
      markers.push({
        time: b.time,
        position: "belowBar",
        shape: "circle",
        color: "#26a69a",
        text: String(b.low),
      });
  }
  return markers;
}

// Williams fractals with the rules of TradingView's built-in: the n bars after the fractal bar must be strictly
// lower (higher for a down fractal); before it there must be n strictly lower bars, optionally behind up to four
// bars that only match it. Marked on the fractal bar, so the newest n bars never carry one.
function fractalMarkers(bars, n) {
  const markers = [];
  // val(i) is "more extreme is higher": highs for an up fractal, negated lows for a down fractal.
  const isFractal = (c, val) => {
    const x = val(c);
    for (let j = 1; j <= n; j++) if (!(val(c + j) < x)) return false;
    for (let k = 0; k <= 4; k++) {
      let ok = true;
      for (let j = 1; j <= k; j++) if (!(val(c - j) <= x)) ok = false;
      for (let j = 1; j <= n && ok; j++) if (!(val(c - k - j) < x)) ok = false;
      if (ok) return true;
    }
    return false;
  };
  const high = (i) => bars[i]?.high,
    low = (i) => -bars[i]?.low;
  for (let c = n; c + n < bars.length; c++) {
    if (isFractal(c, high))
      markers.push({
        time: bars[c].time,
        position: "aboveBar",
        shape: "arrowDown",
        color: "#ef5350",
      });
    if (isFractal(c, low))
      markers.push({
        time: bars[c].time,
        position: "belowBar",
        shape: "arrowUp",
        color: "#26a69a",
      });
  }
  return markers;
}

// ---------- registry ----------
// Each indicator: inputs (shown in its settings), outputs (one chart series each), and calc().
// overlay: true draws on the price pane; false gets its own pane.
const src = {
  key: "source",
  label: "Source",
  type: "source",
  default: "close",
};
const len = (d, label = "Length") => ({
  key: "length",
  label,
  type: "int",
  default: d,
  min: 1,
});
const line = (key, label, color, extra = {}) => ({
  key,
  label,
  kind: "line",
  color,
  ...extra,
});
const hist = (key, label, color, extra = {}) => ({
  key,
  label,
  kind: "histogram",
  color,
  ...extra,
});

// The futures data attached to the bars, or the reason there is none.
function futuresOf(bars, kind) {
  const d = bars[0]?.futures?.[kind];
  if (!d) return { error: "Funding and open interest aren't available here" };
  return d.points.length ? d : { error: d.error || "No futures data for this coin" };
}

const MA_COLORS = "#2962ff";

// Guppy: six fast EMAs in shades of cyan, six slow ones in shades of red.
const GUPPY = [
  [3, "#80deea"],
  [5, "#4dd0e1"],
  [8, "#26c6da"],
  [10, "#00bcd4"],
  [12, "#00acc1"],
  [15, "#0097a7"],
  [30, "#ef9a9a"],
  [35, "#e57373"],
  [40, "#ef5350"],
  [45, "#e53935"],
  [50, "#d32f2f"],
  [60, "#b71c1c"],
];

function maDef(id, name, fn, extraInputs = []) {
  return {
    id,
    name,
    group: "Moving averages",
    overlay: true,
    inputs: [len(id === "ema" ? 9 : 20), src, ...extraInputs],
    outputs: [line("value", name, MA_COLORS)],
    calc: (bars, p) => ({
      value: fn(source(bars, p.source), p.length, p, bars),
    }),
  };
}

export const INDICATORS = [
  maDef("sma", "Moving Average (SMA)", (s, n) => sma(s, n)),
  maDef("ema", "Exponential Moving Average (EMA)", (s, n) => ema(s, n)),
  maDef("wma", "Weighted Moving Average (WMA)", (s, n) => wma(s, n)),
  maDef("vwma", "Volume Weighted Moving Average (VWMA)", (s, n, p, bars) =>
    vwma(s, source(bars, "volume"), n),
  ),
  maDef("hma", "Hull Moving Average (HMA)", (s, n) => hma(s, n)),
  maDef("dema", "Double EMA (DEMA)", (s, n) => dema(s, n)),
  maDef("tema", "Triple EMA (TEMA)", (s, n) => tema(s, n)),
  maDef("smma", "Smoothed Moving Average (SMMA / RMA)", (s, n) => rma(s, n)),
  maDef(
    "alma",
    "Arnaud Legoux Moving Average (ALMA)",
    (s, n, p) => alma(s, n, p.offset, p.sigma),
    [
      { key: "offset", label: "Offset", type: "float", default: 0.85 },
      { key: "sigma", label: "Sigma", type: "float", default: 6 },
    ],
  ),
  maDef("lsma", "Least Squares Moving Average (LSMA)", (s, n) =>
    linreg(s, n, 0),
  ),
  {
    id: "mcginley",
    name: "McGinley Dynamic",
    group: "Moving averages",
    overlay: true,
    inputs: [len(14), src],
    outputs: [line("value", "McGinley Dynamic", MA_COLORS)],
    calc: (bars, p) => {
      // Starts on the first EMA, then chases price faster when price runs away from it.
      const s = source(bars, p.source),
        e = ema(s, p.length);
      let prev = N;
      return {
        value: s.map((v, i) => {
          prev = isNum(prev)
            ? prev + (v - prev) / (p.length * (v / prev) ** 4)
            : e[i];
          return prev;
        }),
      };
    },
  },
  {
    id: "macross",
    name: "MA Cross",
    group: "Moving averages",
    overlay: true,
    inputs: [
      { key: "fast", label: "Fast length", type: "int", default: 9, min: 1 },
      { key: "slow", label: "Slow length", type: "int", default: 21, min: 1 },
      {
        key: "type",
        label: "Type",
        type: "select",
        options: ["EMA", "SMA"],
        default: "EMA",
      },
      src,
    ],
    outputs: [line("fast", "Fast", "#2962ff"), line("slow", "Slow", "#ff6d00")],
    calc: (bars, p) => {
      const s = source(bars, p.source),
        f = p.type === "SMA" ? sma : ema;
      const fast = f(s, p.fast),
        slow = f(s, p.slow);
      const up = crossover(fast, slow),
        dn = crossunder(fast, slow);
      const markers = [];
      bars.forEach((b, i) => {
        if (up[i])
          markers.push({
            time: b.time,
            position: "belowBar",
            shape: "arrowUp",
            color: "#26a69a",
            text: "Cross up",
          });
        if (dn[i])
          markers.push({
            time: b.time,
            position: "aboveBar",
            shape: "arrowDown",
            color: "#ef5350",
            text: "Cross down",
          });
      });
      return { fast, slow, markers };
    },
  },
  {
    id: "ribbon",
    name: "Moving Average Ribbon",
    group: "Moving averages",
    overlay: true,
    inputs: [src],
    outputs: [
      line("m20", "MA 20", "#f6c309"),
      line("m50", "MA 50", "#fb9800"),
      line("m100", "MA 100", "#fb6500"),
      line("m200", "MA 200", "#f60c0c"),
    ],
    calc: (bars, p) => {
      const s = source(bars, p.source);
      return {
        m20: ema(s, 20),
        m50: ema(s, 50),
        m100: ema(s, 100),
        m200: ema(s, 200),
      };
    },
  },
  {
    id: "guppy",
    name: "Guppy Multiple Moving Average",
    group: "Moving averages",
    overlay: true,
    inputs: [],
    outputs: GUPPY.map(([n, color]) =>
      line(`ema${n}`, `EMA ${n}`, color, { lineWidth: 1 }),
    ),
    calc: (bars) => {
      const c = source(bars, "close");
      return Object.fromEntries(GUPPY.map(([n]) => [`ema${n}`, ema(c, n)]));
    },
  },
  {
    id: "vwap",
    name: "Volume Weighted Average Price (VWAP)",
    group: "Volume",
    overlay: true,
    inputs: [
      { ...src, default: "hlc3" },
      {
        key: "anchor",
        label: "Anchor",
        type: "select",
        options: ["day", "week", "month", "year"],
        default: "day",
      },
    ],
    outputs: [line("value", "VWAP", "#2962ff", { lineWidth: 2 })],
    calc: (bars, p) => {
      const s = source(bars, p.source);
      let key = null,
        start = 0,
        pv = 0,
        v = 0;
      const breaks = new Array(bars.length).fill(false);
      const value = bars.map((b, i) => {
        const k = periodKey(b.time, p.anchor || "day");
        if (k !== key) {
          breaks[i] = sessionBreak(key, start, i); // new session: don't join it to yesterday's line
          key = k;
          start = i;
          pv = 0;
          v = 0;
        }
        const vol = b.volume || 0;
        pv += s[i] * vol;
        v += vol;
        return v ? pv / v : s[i];
      });
      return { value, breaks };
    },
  },
  {
    // VWAP from a bar you pick instead of each session's start. Adding it from the picker asks for a click on the
    // chart; the settings take a date and time. Bands are volume-weighted standard deviations around it.
    id: "avwap",
    name: "Anchored VWAP",
    group: "Volume",
    overlay: true,
    inputs: [
      { key: "anchor", label: "Anchor", type: "time", default: 0 },
      { ...src, default: "hlc3" },
      { key: "showBand1", label: "Band 1", type: "bool", default: true },
      {
        key: "band1",
        label: "StdDev",
        type: "float",
        default: 1,
      },
      { key: "showBand2", label: "Band 2", type: "bool", default: true },
      {
        key: "band2",
        label: "StdDev",
        type: "float",
        default: 2,
      },
    ],
    outputs: [
      line("value", "Anchored VWAP", "#ff9800", { lineWidth: 2 }),
      line("upper1", "Upper band 1", "#26a69a"),
      line("lower1", "Lower band 1", "#26a69a"),
      line("upper2", "Upper band 2", "#7e57c2"),
      line("lower2", "Lower band 2", "#7e57c2"),
    ],
    calc: (bars, p) => {
      const s = source(bars, p.source);
      const n = bars.length;
      // No anchor yet: start 150 bars back so the line shows straight away. An anchor before the loaded history
      // starts at the first bar; one after the last bar draws nothing.
      let a;
      if (!p.anchor) a = Math.max(0, n - 150);
      else if (n && p.anchor <= bars[0].time) a = 0;
      else {
        a = bars.findIndex((b) => b.time >= p.anchor);
        if (a < 0) a = n;
      }
      // A band is off when its box is unticked or its width is 0 (older saved settings used 0).
      const band1 = p.showBand1 !== false && p.band1,
        band2 = p.showBand2 !== false && p.band2;
      const out = { value: [], upper1: [], lower1: [], upper2: [], lower2: [] };
      let pv = 0,
        pv2 = 0,
        v = 0;
      for (let i = 0; i < n; i++) {
        if (i < a) {
          for (const k in out) out[k].push(N);
          continue;
        }
        const vol = bars[i].volume || 0;
        pv += s[i] * vol;
        pv2 += s[i] * s[i] * vol;
        v += vol;
        const vw = v ? pv / v : s[i];
        const sd = v ? Math.sqrt(Math.max(0, pv2 / v - vw * vw)) : 0;
        out.value.push(vw);
        out.upper1.push(band1 ? vw + p.band1 * sd : N);
        out.lower1.push(band1 ? vw - p.band1 * sd : N);
        out.upper2.push(band2 ? vw + p.band2 * sd : N);
        out.lower2.push(band2 ? vw - p.band2 * sd : N);
      }
      return out;
    },
  },
  {
    id: "twap",
    name: "Time Weighted Average Price (TWAP)",
    group: "Volume",
    overlay: true,
    inputs: [
      {
        key: "anchor",
        label: "Anchor",
        type: "select",
        options: ["day", "week", "month"],
        default: "day",
      },
    ],
    outputs: [line("value", "TWAP", "#ff6d00", { lineWidth: 2 })],
    calc: (bars, p) => {
      // Plain average of ohlc4 since the period began, volume ignored. Starts over at each new period.
      const s = source(bars, "ohlc4");
      let key = null,
        start = 0,
        total = 0,
        count = 0;
      const breaks = new Array(bars.length).fill(false);
      const value = bars.map((b, i) => {
        const k = periodKey(b.time, p.anchor);
        if (k !== key) {
          breaks[i] = sessionBreak(key, start, i);
          key = k;
          start = i;
          total = 0;
          count = 0;
        }
        total += s[i];
        count++;
        return total / count;
      });
      return { value, breaks };
    },
  },
  {
    id: "bb",
    name: "Bollinger Bands",
    group: "Volatility",
    overlay: true,
    inputs: [
      len(20),
      src,
      { key: "mult", label: "StdDev", type: "float", default: 2 },
    ],
    outputs: [
      line("upper", "Upper", "#f23645"),
      line("basis", "Basis", "#2962ff"),
      line("lower", "Lower", "#089981"),
    ],
    fill: { a: "upper", b: "lower", up: "rgba(33,150,243,0.1)" },
    calc: (bars, p) => {
      const s = source(bars, p.source),
        basis = sma(s, p.length),
        sd = stdev(s, p.length);
      return {
        basis,
        upper: basis.map((v, i) => v + p.mult * sd[i]),
        lower: basis.map((v, i) => v - p.mult * sd[i]),
      };
    },
  },
  {
    id: "bbpb",
    name: "Bollinger Bands %B",
    group: "Volatility",
    overlay: false,
    inputs: [
      len(20),
      src,
      { key: "mult", label: "StdDev", type: "float", default: 2 },
    ],
    outputs: [line("value", "%B", "#22ab94")],
    levels: [0, 0.5, 1],
    calc: (bars, p) => {
      const s = source(bars, p.source),
        basis = sma(s, p.length),
        sd = stdev(s, p.length);
      return {
        value: s.map(
          (v, i) => (v - (basis[i] - p.mult * sd[i])) / (2 * p.mult * sd[i]),
        ),
      };
    },
  },
  {
    id: "bbw",
    name: "Bollinger BandWidth",
    group: "Volatility",
    overlay: false,
    inputs: [
      len(20),
      src,
      { key: "mult", label: "StdDev", type: "float", default: 2 },
    ],
    outputs: [line("value", "BBW", "#2962ff")],
    calc: (bars, p) => {
      const s = source(bars, p.source),
        basis = sma(s, p.length),
        sd = stdev(s, p.length);
      return { value: basis.map((b, i) => ((2 * p.mult * sd[i]) / b) * 100) };
    },
  },
  {
    id: "bbtrend",
    name: "BBTrend",
    group: "Volatility",
    overlay: false,
    inputs: [
      { key: "short", label: "Short length", type: "int", default: 20 },
      { key: "long", label: "Long length", type: "int", default: 50 },
      { key: "mult", label: "StdDev", type: "float", default: 2 },
    ],
    outputs: [hist("value", "BBTrend", "#26a69a")],
    levels: [0],
    calc: (bars, p) => {
      const c = source(bars, "close");
      const bands = (n) => {
        const mid = sma(c, n),
          sd = stdev(c, n);
        return {
          mid,
          upper: mid.map((v, i) => v + p.mult * sd[i]),
          lower: mid.map((v, i) => v - p.mult * sd[i]),
        };
      };
      const s = bands(p.short),
        l = bands(p.long);
      const value = s.mid.map(
        (m, i) =>
          ((Math.abs(s.lower[i] - l.lower[i]) -
            Math.abs(s.upper[i] - l.upper[i])) /
            m) *
          100,
      );
      return {
        value,
        colors: value.map((v) => (v >= 0 ? "#26a69a" : "#ef5350")),
      };
    },
  },
  {
    id: "kc",
    name: "Keltner Channels",
    group: "Volatility",
    overlay: true,
    inputs: [
      len(20),
      { key: "mult", label: "Multiplier", type: "float", default: 2 },
      { key: "atrLength", label: "ATR length", type: "int", default: 10 },
      src,
    ],
    outputs: [
      line("upper", "Upper", "#2962ff"),
      line("basis", "Basis", "#2962ff"),
      line("lower", "Lower", "#2962ff"),
    ],
    calc: (bars, p) => {
      const basis = ema(source(bars, p.source), p.length),
        a = atr(bars, p.atrLength);
      return {
        basis,
        upper: basis.map((v, i) => v + p.mult * a[i]),
        lower: basis.map((v, i) => v - p.mult * a[i]),
      };
    },
  },
  {
    id: "donchian",
    name: "Donchian Channels",
    group: "Volatility",
    overlay: true,
    inputs: [len(20)],
    outputs: [
      line("upper", "Upper", "#2962ff"),
      line("basis", "Basis", "#ff6d00"),
      line("lower", "Lower", "#2962ff"),
    ],
    calc: (bars, p) => {
      const upper = highest(source(bars, "high"), p.length),
        lower = lowest(source(bars, "low"), p.length);
      return { upper, lower, basis: upper.map((v, i) => (v + lower[i]) / 2) };
    },
  },
  {
    id: "envelope",
    name: "Envelope",
    group: "Volatility",
    overlay: true,
    inputs: [
      len(20),
      { key: "percent", label: "Percent", type: "float", default: 10 },
      src,
    ],
    outputs: [
      line("upper", "Upper", "#2962ff"),
      line("basis", "Basis", "#ff6d00"),
      line("lower", "Lower", "#2962ff"),
    ],
    calc: (bars, p) => {
      const basis = sma(source(bars, p.source), p.length),
        k = p.percent / 100;
      return {
        basis,
        upper: basis.map((v) => v * (1 + k)),
        lower: basis.map((v) => v * (1 - k)),
      };
    },
  },
  {
    id: "atr",
    name: "Average True Range (ATR)",
    group: "Volatility",
    overlay: false,
    inputs: [len(14)],
    outputs: [line("value", "ATR", "#b71c1c")],
    calc: (bars, p) => ({ value: atr(bars, p.length) }),
  },
  {
    id: "stdev",
    name: "Standard Deviation",
    group: "Volatility",
    overlay: false,
    inputs: [len(20), src],
    outputs: [line("value", "StdDev", "#2962ff")],
    calc: (bars, p) => ({ value: stdev(source(bars, p.source), p.length) }),
  },
  {
    id: "hv",
    name: "Historical Volatility",
    group: "Volatility",
    overlay: false,
    inputs: [
      len(10),
      { key: "annual", label: "Periods per year", type: "int", default: 365 },
    ],
    outputs: [line("value", "HV", "#2962ff")],
    calc: (bars, p) => {
      const lr = bars.map((b, i) =>
        i ? Math.log(b.close / bars[i - 1].close) : N,
      );
      return {
        value: stdev(lr, p.length).map((v) => 100 * v * Math.sqrt(p.annual)),
      };
    },
  },
  {
    id: "rvi",
    name: "Relative Volatility Index",
    group: "Volatility",
    overlay: false,
    inputs: [
      len(10, "StdDev length"),
      { key: "smoothing", label: "Smoothing length", type: "int", default: 14 },
    ],
    outputs: [line("value", "RVI", "#7e57c2")],
    calc: (bars, p) => {
      // Like RSI, but the up and down halves are the bar-by-bar standard deviation instead of the price change.
      const c = source(bars, "close"),
        ch = change(c),
        sd = stdev(c, p.length);
      const up = ema(
          ch.map((v, i) => (v <= 0 ? 0 : sd[i])),
          p.smoothing,
        ),
        down = ema(
          ch.map((v, i) => (v > 0 ? 0 : sd[i])),
          p.smoothing,
        );
      return { value: up.map((u, i) => (100 * u) / (u + down[i])) };
    },
  },
  {
    id: "rsi",
    name: "Relative Strength Index (RSI)",
    group: "Momentum",
    overlay: false,
    inputs: [
      len(14),
      src,
      { key: "showMa", label: "SMA", type: "bool", default: true },
      {
        key: "maLength",
        label: "Length",
        type: "int",
        default: 14,
        min: 0,
      },
    ],
    outputs: [
      line("value", "RSI", "#7e57c2"),
      line("ma", "RSI-based MA", "#f7c600", { lineWidth: 1 }),
    ],
    levels: [30, 50, 70],
    calc: (bars, p) => {
      const value = rsiOf(source(bars, p.source), p.length);
      return {
        value,
        ma: p.showMa !== false && p.maLength > 0 ? sma(value, p.maLength) : value.map(() => N),
      };
    },
  },
  {
    // Pine's barcolor(): each candle takes the colour of the RSI zone it closed in.
    id: "rsibars",
    name: "RSI Candle Colours",
    group: "Momentum",
    overlay: true,
    inputs: [
      len(14),
      src,
      { key: "z1", label: "Zone 1 below", type: "float", default: 20 },
      { key: "z2", label: "Zone 2 below", type: "float", default: 30 },
      { key: "z3", label: "Zone 3 below", type: "float", default: 50 },
      { key: "z4", label: "Zone 4 below", type: "float", default: 70 },
      { key: "z5", label: "Zone 5 below (zone 6 above)", type: "float", default: 80 },
    ],
    outputs: [],
    calc: (bars, p) => {
      const zones = ["#1565c0", "#26c6da", "#ef9a9a", "#a5d6a7", "#ff9800", "#d500f9"];
      const cuts = [p.z1, p.z2, p.z3, p.z4, p.z5];
      return {
        barColors: rsiOf(source(bars, p.source), p.length).map((v) =>
          Number.isFinite(v) ? zones[cuts.filter((c) => v >= c).length] : null,
        ),
      };
    },
  },
  {
    id: "crsi",
    name: "Connors RSI",
    group: "Momentum",
    overlay: false,
    inputs: [
      { key: "rsiLength", label: "RSI length", type: "int", default: 3 },
      { key: "streakLength", label: "Up/Down length", type: "int", default: 2 },
      {
        key: "rankLength",
        label: "ROC percent rank",
        type: "int",
        default: 100,
      },
    ],
    outputs: [line("value", "CRSI", "#2962ff")],
    levels: [30, 70],
    calc: (bars, p) => {
      // The average of three readings: RSI of price, RSI of the up/down streak, and where today's 1-bar ROC ranks.
      const c = source(bars, "close");
      const price = rsiOf(c, p.rsiLength),
        streak = rsiOf(updownStreak(c), p.streakLength),
        rank = percentRank(
          c.map((v, i) => (i ? (100 * (v - c[i - 1])) / c[i - 1] : N)),
          p.rankLength,
        );
      return { value: price.map((v, i) => (v + streak[i] + rank[i]) / 3) };
    },
  },
  {
    id: "stoch",
    name: "Stochastic",
    group: "Momentum",
    overlay: false,
    inputs: [
      { key: "k", label: "%K length", type: "int", default: 14 },
      { key: "smoothK", label: "%K smoothing", type: "int", default: 1 },
      { key: "d", label: "%D smoothing", type: "int", default: 3 },
    ],
    outputs: [line("k", "%K", "#2962ff"), line("d", "%D", "#ff6d00")],
    levels: [20, 50, 80],
    calc: (bars, p) => {
      const k = sma(
        stochOf(
          source(bars, "close"),
          source(bars, "high"),
          source(bars, "low"),
          p.k,
        ),
        p.smoothK,
      );
      return { k, d: sma(k, p.d) };
    },
  },
  {
    id: "stochrsi",
    name: "Stochastic RSI",
    group: "Momentum",
    overlay: false,
    inputs: [
      { key: "smoothK", label: "K", type: "int", default: 3 },
      { key: "smoothD", label: "D", type: "int", default: 3 },
      { key: "rsiLength", label: "RSI length", type: "int", default: 14 },
      {
        key: "stochLength",
        label: "Stochastic length",
        type: "int",
        default: 14,
      },
      src,
    ],
    outputs: [line("k", "K", "#2962ff"), line("d", "D", "#ff6d00")],
    levels: [20, 50, 80],
    calc: (bars, p) => {
      const r = rsiOf(source(bars, p.source), p.rsiLength);
      const k = sma(stochOf(r, r, r, p.stochLength), p.smoothK);
      return { k, d: sma(k, p.smoothD) };
    },
  },
  {
    id: "macd",
    name: "MACD",
    group: "Momentum",
    overlay: false,
    inputs: [
      { key: "fast", label: "Fast length", type: "int", default: 12 },
      { key: "slow", label: "Slow length", type: "int", default: 26 },
      { key: "signal", label: "Signal smoothing", type: "int", default: 9 },
      src,
    ],
    outputs: [
      hist("hist", "Histogram", "#26a69a"),
      line("macd", "MACD", "#2962ff"),
      line("signal", "Signal", "#ff6d00"),
    ],
    calc: (bars, p) => {
      return macdFrom(source(bars, p.source), p);
    },
  },
  {
    id: "cci",
    name: "Commodity Channel Index (CCI)",
    group: "Momentum",
    overlay: false,
    inputs: [len(20), { ...src, default: "hlc3" }],
    outputs: [line("value", "CCI", "#2962ff")],
    levels: [-100, 0, 100],
    calc: (bars, p) => {
      const s = source(bars, p.source),
        m = sma(s, p.length),
        d = dev(s, p.length);
      return { value: s.map((v, i) => (v - m[i]) / (0.015 * d[i])) };
    },
  },
  {
    id: "willr",
    name: "Williams %R",
    group: "Momentum",
    overlay: false,
    inputs: [len(14)],
    outputs: [line("value", "%R", "#7e57c2")],
    levels: [-80, -50, -20],
    calc: (bars, p) => {
      const hh = highest(source(bars, "high"), p.length),
        ll = lowest(source(bars, "low"), p.length);
      return {
        value: bars.map((b, i) => (100 * (b.close - hh[i])) / (hh[i] - ll[i])),
      };
    },
  },
  {
    id: "fisher",
    name: "Fisher Transform",
    group: "Momentum",
    overlay: false,
    inputs: [len(9)],
    outputs: [
      line("fisher", "Fisher", "#2962ff"),
      line("trigger", "Trigger", "#ff6d00"),
    ],
    levels: [-1.5, -0.75, 0, 0.75, 1.5],
    calc: (bars, p) => {
      const h2 = source(bars, "hl2"),
        hi = highest(h2, p.length),
        lo = lowest(h2, p.length);
      const fisher = new Array(bars.length).fill(N);
      let value = 0,
        fish = 0;
      for (let i = p.length - 1; i < bars.length; i++) {
        // A flat window counts as 0 on the 0..1 scale.
        const ratio = hi[i] === lo[i] ? 0 : (h2[i] - lo[i]) / (hi[i] - lo[i]);
        // TradingView snaps anything past 0.99 to 0.999 rather than clamping it.
        const v = 0.66 * (ratio - 0.5) + 0.67 * value;
        value = v > 0.99 ? 0.999 : v < -0.99 ? -0.999 : v;
        fish = 0.5 * Math.log((1 + value) / (1 - value)) + 0.5 * fish;
        fisher[i] = fish;
      }
      return { fisher, trigger: fisher.map((v, i) => (i ? fisher[i - 1] : N)) };
    },
  },
  {
    id: "roc",
    name: "Rate Of Change (ROC)",
    group: "Momentum",
    overlay: false,
    inputs: [len(9), src],
    outputs: [line("value", "ROC", "#2962ff")],
    levels: [0],
    calc: (bars, p) => {
      const s = source(bars, p.source);
      return {
        value: s.map((v, i) =>
          i >= p.length ? (100 * (v - s[i - p.length])) / s[i - p.length] : N,
        ),
      };
    },
  },
  {
    id: "mom",
    name: "Momentum",
    group: "Momentum",
    overlay: false,
    inputs: [len(10), src],
    outputs: [line("value", "Momentum", "#2962ff")],
    levels: [0],
    calc: (bars, p) => ({ value: change(source(bars, p.source), p.length) }),
  },
  {
    id: "mfi",
    name: "Money Flow Index (MFI)",
    group: "Volume",
    overlay: false,
    inputs: [len(14)],
    outputs: [line("value", "MFI", "#7e57c2")],
    levels: [20, 50, 80],
    calc: (bars, p) => {
      const tp = source(bars, "hlc3"),
        ch = change(tp);
      const up = sum(
        bars.map((b, i) =>
          isNum(ch[i]) ? (ch[i] <= 0 ? 0 : (b.volume || 0) * tp[i]) : N,
        ),
        p.length,
      );
      const dn = sum(
        bars.map((b, i) =>
          isNum(ch[i]) ? (ch[i] >= 0 ? 0 : (b.volume || 0) * tp[i]) : N,
        ),
        p.length,
      );
      return {
        value: up.map((u, i) =>
          dn[i] === 0 ? 100 : 100 - 100 / (1 + u / dn[i]),
        ),
      };
    },
  },
  {
    id: "cmo",
    name: "Chande Momentum Oscillator",
    group: "Momentum",
    overlay: false,
    inputs: [len(9), src],
    outputs: [line("value", "CMO", "#2962ff")],
    levels: [-50, 0, 50],
    calc: (bars, p) => {
      const ch = change(source(bars, p.source));
      const su = sum(
          ch.map((v) => (isNum(v) ? Math.max(v, 0) : N)),
          p.length,
        ),
        sd = sum(
          ch.map((v) => (isNum(v) ? Math.max(-v, 0) : N)),
          p.length,
        );
      return { value: su.map((u, i) => (100 * (u - sd[i])) / (u + sd[i])) };
    },
  },
  {
    id: "rci",
    name: "Rank Correlation Index",
    group: "Momentum",
    overlay: false,
    inputs: [len(9)],
    outputs: [line("value", "RCI", "#2962ff")],
    levels: [0],
    calc: (bars, p) => {
      // Spearman correlation of time order against price order over the window, x100. Ties share an average rank.
      const c = source(bars, "close"),
        time = Array.from({ length: p.length }, (_, k) => k + 1);
      return {
        value: c.map((_, i) => {
          if (i < p.length - 1) return N;
          const w = c.slice(i - p.length + 1, i + 1);
          return w.every(isNum) ? 100 * pearson(time, avgRanks(w)) : N;
        }),
      };
    },
  },
  {
    id: "trix",
    name: "TRIX",
    group: "Momentum",
    overlay: false,
    inputs: [len(18)],
    outputs: [line("value", "TRIX", "#f23645")],
    levels: [0],
    calc: (bars, p) => {
      const l = bars.map((b) => Math.log(b.close));
      return {
        value: change(ema(ema(ema(l, p.length), p.length), p.length)).map(
          (v) => 10000 * v,
        ),
      };
    },
  },
  {
    id: "ao",
    name: "Awesome Oscillator",
    group: "Momentum",
    overlay: false,
    inputs: [],
    outputs: [hist("value", "AO", "#26a69a")],
    calc: (bars) => {
      const hl2 = source(bars, "hl2"),
        slow = sma(hl2, 34),
        v = sma(hl2, 5).map((x, i) => x - slow[i]);
      return {
        value: v,
        colors: v.map((x, i) => (i && x >= v[i - 1] ? "#26a69a" : "#ef5350")),
      };
    },
  },
  {
    id: "uo",
    name: "Ultimate Oscillator",
    group: "Momentum",
    overlay: false,
    inputs: [
      { key: "fast", label: "Fast", type: "int", default: 7 },
      { key: "middle", label: "Middle", type: "int", default: 14 },
      { key: "slow", label: "Slow", type: "int", default: 28 },
    ],
    outputs: [line("value", "UO", "#f23645")],
    levels: [30, 50, 70],
    calc: (bars, p) => {
      const bp = bars.map((b, i) =>
        i ? b.close - Math.min(b.low, bars[i - 1].close) : N,
      );
      const trr = bars.map((b, i) =>
        i
          ? Math.max(b.high, bars[i - 1].close) -
            Math.min(b.low, bars[i - 1].close)
          : N,
      );
      const avg = (n) => {
        const t = sum(trr, n);
        return sum(bp, n).map((v, i) => v / t[i]);
      };
      const a = avg(p.fast),
        b = avg(p.middle),
        c = avg(p.slow);
      return { value: a.map((v, i) => (100 * (4 * v + 2 * b[i] + c[i])) / 7) };
    },
  },
  {
    id: "tsi",
    name: "True Strength Index",
    group: "Momentum",
    overlay: false,
    inputs: [
      { key: "long", label: "Long length", type: "int", default: 25 },
      { key: "short", label: "Short length", type: "int", default: 13 },
      { key: "signal", label: "Signal length", type: "int", default: 13 },
    ],
    outputs: [
      line("value", "TSI", "#2962ff"),
      line("signal", "Signal", "#f23645"),
    ],
    levels: [0],
    calc: (bars, p) => {
      const pc = change(source(bars, "close"));
      const num = ema(ema(pc, p.long), p.short),
        den = ema(ema(pc.map(Math.abs), p.long), p.short);
      const value = num.map((v, i) => (100 * v) / den[i]);
      return { value, signal: ema(value, p.signal) };
    },
  },
  {
    id: "smiergodic",
    name: "SMI Ergodic Indicator/Oscillator",
    group: "Momentum",
    overlay: false,
    inputs: [
      { key: "long", label: "Long length", type: "int", default: 20 },
      { key: "short", label: "Short length", type: "int", default: 5 },
      { key: "signal", label: "Signal length", type: "int", default: 5 },
    ],
    outputs: [
      hist("osc", "Oscillator", "#26a69a"),
      line("smi", "SMI", "#2962ff"),
      line("signal", "Signal", "#ff6d00"),
    ],
    levels: [0],
    calc: (bars, p) => {
      // The true strength index on a -1..1 scale (not x100).
      const pc = change(source(bars, "close"));
      const num = ema(ema(pc, p.short), p.long),
        den = ema(ema(pc.map(Math.abs), p.short), p.long);
      const smi = num.map((v, i) => v / den[i]);
      const signal = ema(smi, p.signal);
      return { smi, signal, osc: smi.map((v, i) => v - signal[i]) };
    },
  },
  {
    id: "ppo",
    name: "Price Oscillator (PPO)",
    group: "Momentum",
    overlay: false,
    inputs: [
      { key: "fast", label: "Fast", type: "int", default: 12 },
      { key: "slow", label: "Slow", type: "int", default: 26 },
      { key: "signal", label: "Signal", type: "int", default: 9 },
      src,
    ],
    outputs: [
      line("value", "PPO", "#2962ff"),
      line("signal", "Signal", "#ff6d00"),
    ],
    levels: [0],
    calc: (bars, p) => {
      const s = source(bars, p.source),
        f = ema(s, p.fast),
        sl = ema(s, p.slow);
      const value = f.map((v, i) => ((v - sl[i]) / sl[i]) * 100);
      return { value, signal: ema(value, p.signal) };
    },
  },
  {
    id: "coppock",
    name: "Coppock Curve",
    group: "Momentum",
    overlay: false,
    inputs: [
      { key: "wma", label: "WMA length", type: "int", default: 10 },
      { key: "long", label: "Long ROC", type: "int", default: 14 },
      { key: "short", label: "Short ROC", type: "int", default: 11 },
    ],
    outputs: [line("value", "Coppock", "#2962ff")],
    levels: [0],
    calc: (bars, p) => {
      const c = source(bars, "close"),
        roc = (n) =>
          c.map((v, i) => (i >= n ? (100 * (v - c[i - n])) / c[i - n] : N));
      const l = roc(p.long),
        s = roc(p.short);
      return {
        value: wma(
          l.map((v, i) => v + s[i]),
          p.wma,
        ),
      };
    },
  },
  {
    id: "kst",
    name: "Know Sure Thing",
    group: "Momentum",
    overlay: false,
    inputs: [
      { key: "roc1", label: "ROC 1", type: "int", default: 10 },
      { key: "roc2", label: "ROC 2", type: "int", default: 15 },
      { key: "roc3", label: "ROC 3", type: "int", default: 20 },
      { key: "roc4", label: "ROC 4", type: "int", default: 30 },
      { key: "sma1", label: "SMA 1", type: "int", default: 10 },
      { key: "sma2", label: "SMA 2", type: "int", default: 10 },
      { key: "sma3", label: "SMA 3", type: "int", default: 10 },
      { key: "sma4", label: "SMA 4", type: "int", default: 15 },
      { key: "signal", label: "Signal length", type: "int", default: 9 },
    ],
    outputs: [
      line("kst", "KST", "#089981"),
      line("signal", "Signal", "#f23645"),
    ],
    levels: [0],
    calc: (bars, p) => {
      const c = source(bars, "close");
      const smaRoc = (r, s) =>
        sma(
          c.map((v, i) => (i >= r ? (100 * (v - c[i - r])) / c[i - r] : N)),
          s,
        );
      const a = smaRoc(p.roc1, p.sma1),
        b = smaRoc(p.roc2, p.sma2),
        d = smaRoc(p.roc3, p.sma3),
        e = smaRoc(p.roc4, p.sma4);
      const kst = a.map((v, i) => v + 2 * b[i] + 3 * d[i] + 4 * e[i]);
      return { kst, signal: sma(kst, p.signal) };
    },
  },
  {
    id: "dpo",
    name: "Detrended Price Oscillator",
    group: "Momentum",
    overlay: false,
    inputs: [
      len(21, "Period"),
      {
        key: "centered",
        label: "Centered",
        type: "select",
        options: ["Off", "On"],
        default: "Off",
      },
    ],
    outputs: [line("value", "DPO", "#43a047")],
    levels: [0],
    calc: (bars, p) => {
      const c = source(bars, "close"),
        back = Math.floor(p.length / 2) + 1,
        ma = sma(c, p.length);
      // Off: today's close against the average from `back` bars ago. On: each close against the average centred
      // on it, which means looking `back` bars ahead, so the whole line is drawn `back` bars earlier.
      if (p.centered === "On")
        return {
          value: shiftForward(
            ma.map((m, i) => c[i - back] - m),
            -back,
          ),
        };
      return { value: c.map((v, i) => v - ma[i - back]) };
    },
  },
  {
    id: "elder",
    name: "Elder Ray (Bull/Bear Power)",
    group: "Momentum",
    overlay: false,
    inputs: [len(13)],
    outputs: [
      hist("bull", "Bull power", "#26a69a"),
      hist("bear", "Bear power", "#ef5350"),
    ],
    levels: [0],
    calc: (bars, p) => {
      const e = ema(source(bars, "close"), p.length);
      return {
        bull: bars.map((b, i) => b.high - e[i]),
        bear: bars.map((b, i) => b.low - e[i]),
      };
    },
  },
  {
    id: "bop",
    name: "Balance of Power",
    group: "Momentum",
    overlay: false,
    inputs: [],
    outputs: [line("value", "BOP", "#f23645")],
    levels: [0],
    calc: (bars) => ({
      value: bars.map((b) =>
        b.high === b.low ? 0 : (b.close - b.open) / (b.high - b.low),
      ),
    }),
  },
  {
    id: "rvgi",
    name: "Relative Vigor Index",
    group: "Momentum",
    overlay: false,
    inputs: [len(10)],
    outputs: [
      line("value", "RVGI", "#089981"),
      line("signal", "Signal", "#f23645"),
    ],
    levels: [0],
    calc: (bars, p) => {
      const num = swma(bars.map((b) => b.close - b.open)),
        den = swma(bars.map((b) => b.high - b.low));
      const sn = sum(num, p.length),
        sd = sum(den, p.length);
      const value = sn.map((v, i) => v / sd[i]);
      return { value, signal: swma(value) };
    },
  },
  {
    id: "dmi",
    name: "Directional Movement (DMI / ADX)",
    group: "Trend",
    overlay: false,
    inputs: [
      { key: "diLength", label: "DI length", type: "int", default: 14 },
      { key: "adxSmoothing", label: "ADX smoothing", type: "int", default: 14 },
    ],
    outputs: [
      line("adx", "ADX", "#f23645"),
      line("plus", "+DI", "#2962ff"),
      line("minus", "-DI", "#ff6d00"),
    ],
    calc: (bars, p) => dmiOf(bars, p.diLength, p.adxSmoothing),
  },
  {
    id: "adx",
    name: "Average Directional Index (ADX)",
    group: "Trend",
    overlay: false,
    inputs: [
      { key: "diLength", label: "DI length", type: "int", default: 14 },
      { key: "adxSmoothing", label: "ADX smoothing", type: "int", default: 14 },
    ],
    outputs: [line("adx", "ADX", "#f23645")],
    levels: [20, 25],
    calc: (bars, p) => ({ adx: dmiOf(bars, p.diLength, p.adxSmoothing).adx }),
  },
  {
    id: "aroon",
    name: "Aroon",
    group: "Trend",
    overlay: false,
    inputs: [len(14)],
    outputs: [
      line("up", "Aroon up", "#ff6d00"),
      line("down", "Aroon down", "#2962ff"),
    ],
    calc: (bars, p) => {
      const hb = extremeBars(
        source(bars, "high"),
        p.length + 1,
        (a, b) => a > b,
      );
      const lb = extremeBars(
        source(bars, "low"),
        p.length + 1,
        (a, b) => a < b,
      );
      return {
        up: hb.map((v) => (100 * (v + p.length)) / p.length),
        down: lb.map((v) => (100 * (v + p.length)) / p.length),
      };
    },
  },
  {
    id: "vortex",
    name: "Vortex Indicator",
    group: "Trend",
    overlay: false,
    inputs: [len(14)],
    outputs: [
      line("plus", "VI +", "#2962ff"),
      line("minus", "VI -", "#e91e63"),
    ],
    calc: (bars, p) => {
      const vmp = sum(
        bars.map((b, i) => (i ? Math.abs(b.high - bars[i - 1].low) : N)),
        p.length,
      );
      const vmm = sum(
        bars.map((b, i) => (i ? Math.abs(b.low - bars[i - 1].high) : N)),
        p.length,
      );
      const str = sum(
        tr(bars).map((v, i) => (i ? v : N)),
        p.length,
      );
      return {
        plus: vmp.map((v, i) => v / str[i]),
        minus: vmm.map((v, i) => v / str[i]),
      };
    },
  },
  {
    id: "chop",
    name: "Choppiness Index",
    group: "Trend",
    overlay: false,
    inputs: [len(14)],
    outputs: [line("value", "CHOP", "#2962ff")],
    levels: [38.2, 61.8],
    calc: (bars, p) => {
      const s = sum(tr(bars), p.length),
        hh = highest(source(bars, "high"), p.length),
        ll = lowest(source(bars, "low"), p.length);
      return {
        value: s.map(
          (v, i) =>
            (100 * Math.log10(v / (hh[i] - ll[i]))) / Math.log10(p.length),
        ),
      };
    },
  },
  {
    id: "chopzone",
    name: "Chop Zone",
    group: "Trend",
    overlay: false,
    inputs: [],
    outputs: [hist("value", "Chop Zone", "#fdd835")],
    calc: (bars) => {
      // Colours the bar by the angle of the 34 EMA: cyan and green for a rising trend, orange and red for a
      // falling one, yellow when it is going nowhere.
      const e = ema(source(bars, "close"), 34),
        avg = source(bars, "hlc3"),
        hh = highest(source(bars, "high"), 30),
        ll = lowest(source(bars, "low"), 30);
      const colors = new Array(bars.length).fill("#FDD835");
      const value = bars.map((_, i) => {
        if (!i || !isNum(e[i - 1]) || !isNum(e[i])) return N;
        const span = (25 / (hh[i] - ll[i])) * ll[i],
          y2 = ((e[i - 1] - e[i]) / avg[i]) * span;
        const a1 = Math.round(
          (180 * Math.acos(1 / Math.sqrt(1 + y2 * y2))) / Math.PI,
        );
        const a = y2 > 0 ? -a1 : a1;
        colors[i] =
          a >= 5
            ? "#26C6DA"
            : a >= 3.57
              ? "#43A047"
              : a >= 2.14
                ? "#A5D6A7"
                : a >= 0.71
                  ? "#009688"
                  : a <= -5
                    ? "#D50000"
                    : a <= -3.57
                      ? "#E91E63"
                      : a <= -2.14
                        ? "#FF6D00"
                        : a <= -0.71
                          ? "#FFB74D"
                          : "#FDD835";
        return 1;
      });
      return { value, colors };
    },
  },
  {
    id: "trendstrength",
    name: "Trend Strength Index",
    group: "Trend",
    overlay: false,
    inputs: [len(14)],
    outputs: [line("value", "Trend strength", "#2962ff")],
    levels: [0],
    calc: (bars, p) => {
      // Correlation of price with the bar count: +1 a straight climb, -1 a straight fall, 0 no trend.
      const c = source(bars, "close"),
        idx = Array.from({ length: p.length }, (_, k) => k);
      return {
        value: c.map((_, i) => {
          if (i < p.length - 1) return N;
          const w = c.slice(i - p.length + 1, i + 1);
          return w.every(isNum) ? pearson(idx, w) : N;
        }),
      };
    },
  },
  {
    id: "mass",
    name: "Mass Index",
    group: "Trend",
    overlay: false,
    inputs: [len(10)],
    outputs: [line("value", "Mass", "#2962ff")],
    calc: (bars, p) => {
      const span = bars.map((b) => b.high - b.low),
        e1 = ema(span, 9),
        e2 = ema(e1, 9);
      return {
        value: sum(
          e1.map((v, i) => v / e2[i]),
          p.length,
        ),
      };
    },
  },
  {
    id: "psar",
    name: "Parabolic SAR",
    group: "Trend",
    overlay: true,
    inputs: [
      { key: "start", label: "Start", type: "float", default: 0.02 },
      { key: "inc", label: "Increment", type: "float", default: 0.02 },
      { key: "max", label: "Max value", type: "float", default: 0.2 },
    ],
    outputs: [line("value", "SAR", "#2962ff", { dots: true })],
    calc: (bars, p) => ({ value: psarOf(bars, p.start, p.inc, p.max) }),
  },
  {
    id: "supertrend",
    name: "Supertrend",
    group: "Trend",
    overlay: true,
    inputs: [
      { key: "atrLength", label: "ATR length", type: "int", default: 10 },
      { key: "factor", label: "Factor", type: "float", default: 3 },
    ],
    outputs: [
      line("up", "Up trend", "#26a69a", { lineWidth: 2 }),
      line("down", "Down trend", "#ef5350", { lineWidth: 2 }),
    ],
    calc: (bars, p) => {
      const { st, dir } = supertrendOf(bars, p.factor, p.atrLength);
      return {
        up: st.map((v, i) => (dir[i] < 0 ? v : N)),
        down: st.map((v, i) => (dir[i] > 0 ? v : N)),
        direction: dir,
      };
    },
  },
  {
    id: "vstop",
    name: "Volatility Stop",
    group: "Trend",
    overlay: true,
    inputs: [
      len(20, "ATR length"),
      { key: "factor", label: "Factor", type: "float", default: 2 },
    ],
    outputs: [
      line("up", "Up trend", "#26a69a", { lineWidth: 2 }),
      line("down", "Down trend", "#ef5350", { lineWidth: 2 }),
    ],
    calc: (bars, p) => vstopOf(bars, p.length, p.factor),
  },
  {
    id: "cks",
    name: "Chande Kroll Stop",
    group: "Trend",
    overlay: true,
    inputs: [
      { key: "p", label: "ATR length (p)", type: "int", default: 10 },
      { key: "x", label: "ATR multiplier (x)", type: "float", default: 1 },
      { key: "q", label: "Stop length (q)", type: "int", default: 9 },
    ],
    outputs: [
      line("stopLong", "Stop long", "#26a69a"),
      line("stopShort", "Stop short", "#ef5350"),
    ],
    calc: (bars, { p, x, q }) => {
      const a = atr(bars, p),
        hh = highest(source(bars, "high"), p),
        ll = lowest(source(bars, "low"), p);
      const firstHigh = hh.map((v, i) => v - x * a[i]),
        firstLow = ll.map((v, i) => v + x * a[i]);
      return {
        stopShort: whole(highest(firstHigh, q), firstHigh, q),
        stopLong: whole(lowest(firstLow, q), firstLow, q),
      };
    },
  },
  {
    id: "ichimoku",
    name: "Ichimoku Cloud",
    group: "Trend",
    overlay: true,
    inputs: [
      { key: "conversion", label: "Conversion line", type: "int", default: 9 },
      { key: "base", label: "Base line", type: "int", default: 26 },
      { key: "spanB", label: "Leading span B", type: "int", default: 52 },
      { key: "displacement", label: "Lagging span", type: "int", default: 26 },
    ],
    outputs: [
      line("conversion", "Conversion", "#2962ff"),
      line("base", "Base", "#b71c1c"),
      line("lagging", "Lagging span", "#43a047"),
      line("spanA", "Leading span A", "#a5d6a7"),
      line("spanB", "Leading span B", "#ef9a9a"),
    ],
    fill: { a: "spanA", b: "spanB", up: "rgba(67,160,71,0.2)", down: "rgba(244,67,54,0.2)" },
    calc: (bars, p) => {
      const hi = source(bars, "high"),
        lo = source(bars, "low");
      const mid = (n) => {
        const ll = lowest(lo, n);
        return highest(hi, n).map((v, i) => (v + ll[i]) / 2);
      };
      const conversion = mid(p.conversion),
        base = mid(p.base);
      const a = conversion.map((v, i) => (v + base[i]) / 2),
        b = mid(p.spanB);
      const off = p.displacement - 1;
      return {
        conversion,
        base,
        lagging: shiftForward(source(bars, "close"), -off),
        spanA: shiftForward(a, off),
        spanB: shiftForward(b, off),
        extendBars: off,
      };
    },
  },
  {
    id: "alligator",
    name: "Williams Alligator",
    group: "Trend",
    overlay: true,
    inputs: [
      { key: "jawLength", label: "Jaw length", type: "int", default: 13 },
      { key: "jawOffset", label: "Jaw offset", type: "int", default: 8 },
      { key: "teethLength", label: "Teeth length", type: "int", default: 8 },
      { key: "teethOffset", label: "Teeth offset", type: "int", default: 5 },
      { key: "lipsLength", label: "Lips length", type: "int", default: 5 },
      { key: "lipsOffset", label: "Lips offset", type: "int", default: 3 },
    ],
    outputs: [
      line("jaw", "Jaw", "#2962ff"),
      line("teeth", "Teeth", "#e91e63"),
      line("lips", "Lips", "#66bb6a"),
    ],
    calc: (bars, p) => {
      // Three smoothed averages of the bar midpoint, each drawn a few bars ahead of the bar it was computed on.
      const h2 = source(bars, "hl2");
      return {
        jaw: shiftForward(rma(h2, p.jawLength), p.jawOffset),
        teeth: shiftForward(rma(h2, p.teethLength), p.teethOffset),
        lips: shiftForward(rma(h2, p.lipsLength), p.lipsOffset),
        extendBars: Math.max(p.jawOffset, p.teethOffset, p.lipsOffset),
      };
    },
  },
  {
    id: "pivots",
    name: "Pivot Points Standard",
    noAutoscale: true,
    group: "Trend",
    overlay: true,
    inputs: [
      {
        key: "period",
        label: "Pivot period",
        type: "select",
        options: ["auto", "day", "week", "month", "year"],
        default: "auto",
      },
    ],
    outputs: [
      line("r3", "R3", "#ef5350", { lineWidth: 1 }),
      line("r2", "R2", "#ef5350", { lineWidth: 1 }),
      line("r1", "R1", "#ef5350", { lineWidth: 1 }),
      line("p", "P", "#ff9800", { lineWidth: 1 }),
      line("s1", "S1", "#26a69a", { lineWidth: 1 }),
      line("s2", "S2", "#26a69a", { lineWidth: 1 }),
      line("s3", "S3", "#26a69a", { lineWidth: 1 }),
    ],
    calc: (bars, p) => pivotsOf(bars, p.period),
  },
  {
    id: "pdhl",
    name: "Previous Day High/Low",
    noAutoscale: true,
    group: "Trend",
    overlay: true,
    inputs: [
      {
        key: "period",
        label: "Previous",
        type: "select",
        options: ["day", "week", "month"],
        default: "day",
      },
    ],
    outputs: [
      line("high", "Prev high", "#ef5350", { lineWidth: 1 }),
      line("low", "Prev low", "#26a69a", { lineWidth: 1 }),
    ],
    calc: (bars, p) => {
      // Each bar shows the high and low of the whole period before the one it's in.
      const high = new Array(bars.length).fill(N),
        low = new Array(bars.length).fill(N),
        breaks = new Array(bars.length).fill(false);
      let key = null,
        cur = null,
        prev = null;
      bars.forEach((b, i) => {
        const k = periodKey(b.time, p.period);
        if (k !== key) {
          prev = cur;
          cur = { h: b.high, l: b.low };
          key = k;
          breaks[i] = true;
        } else {
          cur.h = Math.max(cur.h, b.high);
          cur.l = Math.min(cur.l, b.low);
        }
        if (prev) {
          high[i] = prev.h;
          low[i] = prev.l;
        }
      });
      return { high, low, breaks };
    },
  },
  {
    id: "keylevels",
    name: "Key Levels",
    noAutoscale: true,
    axisLabels: true,
    group: "Trend",
    overlay: true,
    inputs: [
      {
        key: "period",
        label: "Levels from the previous",
        type: "select",
        options: ["auto", "day", "week", "month"],
        default: "auto",
      },
      // Option words double as the legend text ("Key Levels auto open sessions").
      { key: "showOpen", label: "This period's open", type: "select", options: ["open", "no open"], default: "open" },
      { key: "sessions", label: "Mark Tokyo, London and New York opens", type: "select", options: ["sessions", "no sessions"], default: "sessions" },
    ],
    outputs: [
      line("high", "Prev high", "#ef5350", { lineWidth: 1 }),
      line("low", "Prev low", "#26a69a", { lineWidth: 1 }),
      line("close", "Prev close", "#ff9800", { lineWidth: 1 }),
      line("open", "Open", "#9598a1", { lineWidth: 1 }),
    ],
    calc: (bars, p) => {
      // Auto: the previous day on intraday charts, the previous week on daily charts, the
      // previous month on weekly ones. The smallest gap between early bars is the bar size
      // (a weekend gap on a stock chart would look like a bigger one).
      let step = Infinity;
      for (let i = 1; i < Math.min(bars.length, 12); i++) step = Math.min(step, bars[i].time - bars[i - 1].time);
      if (!Number.isFinite(step)) step = 86400;
      const per = p.period !== "auto" ? p.period : step < 86400 ? "day" : step < 7 * 86400 ? "week" : "month";
      const out = { high: [], low: [], close: [], open: [] };
      for (const k in out) out[k] = new Array(bars.length).fill(N);
      const breaks = new Array(bars.length).fill(false);
      let key = null,
        start = 0,
        cur = null,
        prev = null;
      bars.forEach((b, i) => {
        const k = periodKey(b.time, per);
        if (k !== key) {
          breaks[i] = sessionBreak(key, start, i);
          prev = cur;
          cur = { o: b.open, h: b.high, l: b.low, c: b.close };
          key = k;
          start = i;
        } else {
          cur.h = Math.max(cur.h, b.high);
          cur.l = Math.min(cur.l, b.low);
          cur.c = b.close;
        }
        if (p.showOpen !== "no open") out.open[i] = cur.o;
        if (prev) {
          out.high[i] = prev.h;
          out.low[i] = prev.l;
          out.close[i] = prev.c;
        }
      });
      // Session opens as small flags on the bar they fall in (intraday charts only).
      const markers = [];
      if (p.sessions !== "no sessions" && step < 86400 && bars.length) {
        const opens = sessionEvents(bars[0].time, bars.at(-1).time + step).filter((e) => e.kind === "open");
        let j = 0;
        for (const e of opens) {
          while (j + 1 < bars.length && bars[j + 1].time <= e.time) j++;
          if (bars[j].time <= e.time && e.time < bars[j].time + step)
            markers.push({ time: bars[j].time, position: "belowBar", shape: "arrowUp", color: e.session.color, text: e.session.name });
        }
      }
      return { ...out, breaks, markers };
    },
  },
  {
    id: "pivotshl",
    name: "Pivot Points High Low",
    group: "Trend",
    overlay: true,
    inputs: [
      { key: "left", label: "Bars to the left", type: "int", default: 10 },
      { key: "right", label: "Bars to the right", type: "int", default: 10 },
    ],
    outputs: [],
    calc: (bars, p) => ({ markers: pivotMarkers(bars, p.left, p.right) }),
  },
  {
    id: "zigzag",
    name: "Zig Zag",
    group: "Trend",
    overlay: true,
    inputs: [
      { key: "deviation", label: "Deviation (%)", type: "float", default: 5 },
      { key: "depth", label: "Depth", type: "int", default: 10 },
    ],
    outputs: [line("value", "Zig Zag", "#2962ff", { lineWidth: 2 })],
    calc: (bars, p) => ({ value: zigzagOf(bars, p.deviation, p.depth) }),
  },
  {
    id: "volume",
    name: "Volume",
    volumeFormat: true,
    group: "Volume",
    overlay: false,
    inputs: [
      { key: "showMa", label: "MA", type: "bool", default: true },
      {
        key: "maLength",
        label: "Length",
        type: "int",
        default: 20,
        min: 0,
      },
    ],
    outputs: [
      hist("value", "Volume", "#26a69a"),
      line("ma", "Volume MA", "#2962ff", { lineWidth: 1 }),
    ],
    calc: (bars, p) => {
      const v = source(bars, "volume");
      return {
        value: v,
        colors: bars.map((b) =>
          b.close >= b.open ? "rgba(38,166,154,0.6)" : "rgba(239,83,80,0.6)",
        ),
        ma: p.showMa !== false && p.maLength > 0 ? sma(v, p.maLength) : v.map(() => N),
      };
    },
  },
  {
    id: "obv",
    name: "On Balance Volume (OBV)",
    volumeFormat: true,
    group: "Volume",
    overlay: false,
    inputs: [],
    outputs: [line("value", "OBV", "#2962ff")],
    calc: (bars) => ({
      value: cum(
        bars.map((b, i) =>
          i ? Math.sign(b.close - bars[i - 1].close) * (b.volume || 0) : 0,
        ),
      ),
    }),
  },
  {
    id: "cmf",
    name: "Chaikin Money Flow",
    group: "Volume",
    overlay: false,
    inputs: [len(20)],
    outputs: [line("value", "CMF", "#43a047")],
    levels: [0],
    calc: (bars, p) => {
      const ad = bars.map((b) =>
        b.high === b.low
          ? 0
          : ((2 * b.close - b.low - b.high) / (b.high - b.low)) *
            (b.volume || 0),
      );
      const sv = sum(source(bars, "volume"), p.length);
      return {
        value: sum(ad, p.length).map((v, i) => (sv[i] ? v / sv[i] : 0)),
      };
    },
  },
  {
    id: "ad",
    name: "Accumulation/Distribution",
    volumeFormat: true,
    group: "Volume",
    overlay: false,
    inputs: [],
    outputs: [line("value", "A/D", "#999915")],
    calc: (bars) => ({
      value: cum(
        bars.map((b) =>
          b.high === b.low
            ? 0
            : ((2 * b.close - b.low - b.high) / (b.high - b.low)) *
              (b.volume || 0),
        ),
      ),
    }),
  },
  {
    id: "chaikinosc",
    name: "Chaikin Oscillator",
    volumeFormat: true,
    group: "Volume",
    overlay: false,
    inputs: [
      { key: "fast", label: "Fast length", type: "int", default: 3 },
      { key: "slow", label: "Slow length", type: "int", default: 10 },
    ],
    outputs: [line("value", "Chaikin Osc", "#2962ff")],
    levels: [0],
    calc: (bars, p) => {
      const ad = compute("ad", bars).value,
        fast = ema(ad, p.fast),
        slow = ema(ad, p.slow);
      return { value: fast.map((v, i) => v - slow[i]) };
    },
  },
  {
    id: "pvt",
    name: "Price Volume Trend",
    volumeFormat: true,
    group: "Volume",
    overlay: false,
    inputs: [],
    outputs: [line("value", "PVT", "#2962ff")],
    calc: (bars) => ({
      value: cum(
        bars.map((b, i) =>
          i
            ? ((b.close - bars[i - 1].close) / bars[i - 1].close) *
              (b.volume || 0)
            : 0,
        ),
      ),
    }),
  },
  {
    id: "eom",
    name: "Ease of Movement",
    group: "Volume",
    overlay: false,
    inputs: [
      len(14),
      { key: "divisor", label: "Divisor", type: "int", default: 10000 },
    ],
    outputs: [line("value", "EOM", "#43a047")],
    levels: [0],
    calc: (bars, p) => {
      const hl2 = source(bars, "hl2"),
        ch = change(hl2);
      return {
        value: sma(
          bars.map((b, i) =>
            b.volume ? (p.divisor * ch[i] * (b.high - b.low)) / b.volume : 0,
          ),
          p.length,
        ),
      };
    },
  },
  {
    id: "efi",
    name: "Elder Force Index",
    volumeFormat: true,
    group: "Volume",
    overlay: false,
    inputs: [len(13)],
    outputs: [line("value", "EFI", "#26a69a")],
    levels: [0],
    calc: (bars, p) => {
      const ch = change(source(bars, "close")),
        vol = source(bars, "volume");
      return {
        value: ema(
          ch.map((v, i) => v * vol[i]),
          p.length,
        ),
      };
    },
  },
  {
    id: "kvo",
    name: "Klinger Oscillator",
    volumeFormat: true,
    group: "Volume",
    overlay: false,
    inputs: [
      { key: "fast", label: "Fast length", type: "int", default: 34 },
      { key: "slow", label: "Slow length", type: "int", default: 55 },
      { key: "signal", label: "Signal length", type: "int", default: 13 },
    ],
    outputs: [
      line("kvo", "KVO", "#2962ff"),
      line("signal", "Signal", "#43a047"),
    ],
    levels: [0],
    calc: (bars, p) => {
      // Volume counts for the bar when the typical price rose or held, against it when the price fell.
      const ch = change(source(bars, "hlc3")),
        vol = source(bars, "volume");
      const sv = ch.map((v, i) => (v >= 0 ? vol[i] : -vol[i]));
      const f = ema(sv, p.fast),
        s = ema(sv, p.slow);
      const kvo = f.map((v, i) => v - s[i]);
      return { kvo, signal: ema(kvo, p.signal) };
    },
  },
  {
    id: "volosc",
    name: "Volume Oscillator",
    group: "Volume",
    overlay: false,
    inputs: [
      { key: "short", label: "Short length", type: "int", default: 5 },
      { key: "long", label: "Long length", type: "int", default: 10 },
    ],
    outputs: [line("value", "Volume Osc", "#43a047")],
    levels: [0],
    calc: (bars, p) => {
      const vol = source(bars, "volume"),
        s = ema(vol, p.short),
        l = ema(vol, p.long);
      return { value: s.map((v, i) => (100 * (v - l[i])) / l[i]) };
    },
  },
  {
    id: "netvol",
    name: "Net Volume",
    volumeFormat: true,
    group: "Volume",
    overlay: false,
    inputs: [],
    outputs: [hist("value", "Net volume", "#26a69a")],
    calc: (bars) => {
      const ch = change(source(bars, "close")),
        vol = source(bars, "volume");
      const value = ch.map((v, i) => (v > 0 ? vol[i] : v < 0 ? -vol[i] : 0));
      return {
        value,
        colors: value.map((v) =>
          v >= 0 ? "rgba(38,166,154,0.6)" : "rgba(239,83,80,0.6)",
        ),
      };
    },
  },
  {
    // `futures: true`: these read exchange data that isn't in the bars (lib/futures.js on the
    // server fetches it). Whoever computes them attaches it first with withFutures().
    id: "funding",
    name: "Funding Rate",
    group: "Crypto futures",
    futures: true,
    overlay: false,
    inputs: [],
    outputs: [hist("value", "Funding %", "#26a69a")],
    levels: [{ value: 0, label: "Zero" }],
    calc: (bars) => {
      const d = futuresOf(bars, "funding");
      if (d.error) return { value: bars.map(() => N), error: d.error };
      const value = fundingOnBars(bars, d.points).map((v) => v * 100);
      return { value, colors: value.map((v) => (v >= 0 ? "rgba(38,166,154,0.7)" : "rgba(239,83,80,0.7)")), from: d.source };
    },
  },
  {
    id: "openinterest",
    name: "Open Interest",
    group: "Crypto futures",
    futures: true,
    volumeFormat: true,
    overlay: false,
    inputs: [
      {
        key: "unit",
        label: "Show in",
        type: "select",
        default: "US dollars",
        options: ["US dollars", "Coins"],
        tooltip: "Dollars move with the price too. Coins only change when trades are opened or closed.",
      },
    ],
    outputs: [line("value", "Open interest", "#ffb74d", { lineWidth: 2 })],
    calc: (bars, p) => {
      const d = futuresOf(bars, "oi");
      if (d.error) return { value: bars.map(() => N), error: d.error };
      const coins = oiOnBars(bars, d.points);
      return { value: p.unit === "Coins" ? coins : coins.map((v, i) => v * bars[i].close), from: d.source };
    },
  },
  {
    // Lewis's hedge fund method: label each bar bull, bear or sideways by its trailing return,
    // count how often each state follows each other one, and read tomorrow's odds from today's
    // row. Walk-forward: each bar only uses transitions that had already happened.
    id: "markov",
    name: "Markov Regime (bull, bear, sideways)",
    group: "Quant (bonus)",
    overlay: false,
    inputs: [
      {
        key: "lookback",
        label: "Trailing return (bars)",
        type: "int",
        default: 20,
        min: 2,
      },
      {
        key: "threshold",
        label: "Bull/bear threshold %",
        type: "float",
        default: 5,
      },
      {
        key: "minHistory",
        label: "Transitions before odds show",
        type: "int",
        default: 50,
        min: 5,
      },
    ],
    outputs: [
      hist("signal", "Bull minus bear odds", "#9598a1"),
      line("pbull", "Odds of bull next", "#26a69a"),
      line("pbear", "Odds of bear next", "#ef5350"),
    ],
    levels: [0],
    calc: (bars, p) => {
      const n = bars.length,
        th = p.threshold / 100;
      const state = new Array(n).fill(N),
        signal = new Array(n).fill(N),
        pbull = new Array(n).fill(N),
        pbear = new Array(n).fill(N),
        colors = new Array(n).fill("#9598a1");
      const counts = [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ]; // rows: from bear, sideways, bull
      let seen = 0;
      for (let i = p.lookback; i < n; i++) {
        const r = bars[i].close / bars[i - p.lookback].close - 1;
        state[i] = r >= th ? 1 : r <= -th ? -1 : 0;
        if (Number.isFinite(state[i - 1])) {
          counts[state[i - 1] + 1][state[i] + 1]++;
          seen++;
        }
        const row = counts[state[i] + 1],
          total = row[0] + row[1] + row[2];
        colors[i] =
          state[i] === 1 ? "#26a69a" : state[i] === -1 ? "#ef5350" : "#9598a1";
        if (seen >= p.minHistory && total > 0) {
          pbull[i] = row[2] / total;
          pbear[i] = row[0] / total;
          signal[i] = pbull[i] - pbear[i];
        }
      }
      return { signal, pbull, pbear, state, colors };
    },
  },
  {
    id: "vpvr",
    name: "Volume Profile, visible range (VPVR)",
    group: "Volume",
    overlay: true,
    inputs: [
      { key: "rows", label: "Rows", type: "int", default: 24, min: 4 },
      {
        key: "width",
        label: "Width (% of chart)",
        type: "int",
        default: 30,
        min: 5,
      },
      {
        key: "valueArea",
        label: "Value area %",
        type: "int",
        default: 70,
        min: 10,
      },
      {
        key: "placement",
        label: "Placement",
        type: "select",
        options: ["Right", "Left"],
        default: "Right",
      },
    ],
    outputs: [],
    calc: (bars, p) => ({
      volumeProfile: {
        rows: p.rows,
        width: p.width,
        valueArea: p.valueArea,
        placement: p.placement,
      },
    }),
  },
  {
    id: "svp",
    name: "Session Volume Profile (SVP)",
    group: "Volume",
    overlay: true,
    inputs: [
      {
        key: "period",
        label: "Session",
        type: "select",
        options: ["Auto", "Day", "Week", "Month"],
        default: "Auto",
      },
      { key: "rows", label: "Rows", type: "int", default: 24, min: 4 },
      {
        key: "width",
        label: "Width (% of session)",
        type: "int",
        default: 70,
        min: 5,
      },
      {
        key: "valueArea",
        label: "Value area %",
        type: "int",
        default: 70,
        min: 10,
      },
    ],
    outputs: [],
    calc: (bars, p) => ({
      sessionProfile: {
        period: p.period,
        rows: p.rows,
        width: p.width,
        valueArea: p.valueArea,
      },
    }),
  },
  {
    // Fixed range volume profile (TradingView's FRVP). Adding it asks for a click on the start bar; End left empty
    // runs it to the latest bar, which makes it an anchored volume profile.
    id: "frvp",
    name: "Volume Profile, fixed range / anchored (FRVP)",
    group: "Volume",
    overlay: true,
    inputs: [
      { key: "from", label: "Start", type: "time", default: 0 },
      { key: "to", label: "End (empty = latest bar)", type: "time", default: 0 },
      { key: "rows", label: "Rows", type: "int", default: 24, min: 4 },
      { key: "width", label: "Width (% of range)", type: "int", default: 70, min: 5 },
      { key: "valueArea", label: "Value area %", type: "int", default: 70, min: 10 },
    ],
    outputs: [],
    calc: (bars, p) => ({
      rangeProfile: { from: p.from, to: p.to, rows: p.rows, width: p.width, valueArea: p.valueArea },
    }),
  },
  {
    id: "patterns",
    name: "Candlestick Patterns",
    group: "Patterns",
    overlay: true,
    inputs: [],
    outputs: [],
    calc: (bars) => ({ markers: candlePatterns(bars) }),
  },
  {
    id: "fractals",
    name: "Williams Fractals",
    group: "Patterns",
    overlay: true,
    inputs: [{ key: "periods", label: "Periods", type: "int", default: 2 }],
    outputs: [],
    calc: (bars, p) => ({ markers: fractalMarkers(bars, p.periods) }),
  },
];

function macdFrom(s, p) {
  const f = ema(s, p.fast),
    sl = ema(s, p.slow);
  const macd = f.map((v, i) => v - sl[i]);
  const signal = ema(macd, p.signal);
  const histv = macd.map((v, i) => v - signal[i]);
  const colors = histv.map((v, i) => {
    const prev = i ? histv[i - 1] : 0;
    if (v >= 0) return v >= prev ? "#26a69a" : "#b2dfdb";
    return v <= prev ? "#ef5350" : "#ffcdd2";
  });
  return { macd, signal, hist: histv, colors };
}

function dmiOf(bars, diLen, adxLen) {
  const t = tr(bars);
  const plusDM = bars.map((b, i) => {
    if (!i) return N;
    const up = b.high - bars[i - 1].high,
      down = bars[i - 1].low - b.low;
    return up > down && up > 0 ? up : 0;
  });
  const minusDM = bars.map((b, i) => {
    if (!i) return N;
    const up = b.high - bars[i - 1].high,
      down = bars[i - 1].low - b.low;
    return down > up && down > 0 ? down : 0;
  });
  const trur = rma(
    t.map((v, i) => (i ? v : N)),
    diLen,
  );
  const plus = rma(plusDM, diLen).map((v, i) => (100 * v) / trur[i]);
  const minus = rma(minusDM, diLen).map((v, i) => (100 * v) / trur[i]);
  const dx = plus.map((v, i) => {
    const s = v + minus[i];
    return Math.abs(v - minus[i]) / (s === 0 ? 1 : s);
  });
  return { plus, minus, adx: rma(dx, adxLen).map((v) => 100 * v) };
}

function psarOf(bars, start, inc, max) {
  const out = new Array(bars.length).fill(N);
  if (bars.length < 2) return out;
  let up = bars[1].close >= bars[0].close;
  let af = start,
    ep = up ? bars[0].high : bars[0].low,
    sar = up ? bars[0].low : bars[0].high;
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i],
      p = bars[i - 1];
    sar = sar + af * (ep - sar);
    if (up) {
      sar = Math.min(sar, p.low, i > 1 ? bars[i - 2].low : p.low);
      if (b.low < sar) {
        up = false;
        sar = ep;
        ep = b.low;
        af = start;
      } else if (b.high > ep) {
        ep = b.high;
        af = Math.min(af + inc, max);
      }
    } else {
      sar = Math.max(sar, p.high, i > 1 ? bars[i - 2].high : p.high);
      if (b.high > sar) {
        up = true;
        sar = ep;
        ep = b.high;
        af = start;
      } else if (b.low < ep) {
        ep = b.low;
        af = Math.min(af + inc, max);
      }
    }
    out[i] = sar;
  }
  return out;
}

function supertrendOf(bars, factor, atrLen) {
  const a = atr(bars, atrLen);
  const st = new Array(bars.length).fill(N),
    dir = new Array(bars.length).fill(N);
  let prevUpper = N,
    prevLower = N,
    prevSt = N;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i],
      mid = (b.high + b.low) / 2;
    if (!isNum(a[i])) continue;
    let upper = mid + factor * a[i],
      lower = mid - factor * a[i];
    const prevClose = i ? bars[i - 1].close : N;
    if (isNum(prevLower))
      lower = lower > prevLower || prevClose < prevLower ? lower : prevLower;
    if (isNum(prevUpper))
      upper = upper < prevUpper || prevClose > prevUpper ? upper : prevUpper;
    let d;
    if (!isNum(prevSt)) d = 1;
    else if (prevSt === prevUpper) d = b.close > upper ? -1 : 1;
    else d = b.close < lower ? 1 : -1;
    st[i] = d === -1 ? lower : upper;
    dir[i] = d;
    prevUpper = upper;
    prevLower = lower;
    prevSt = st[i];
  }
  return { st, dir };
}

// Volatility Stop: a trailing stop that rides the best close of the trend minus a multiple of ATR, and flips
// (restarting from the closing price) when the close crosses it. While ATR is still warming up it uses the raw true range.
function vstopOf(bars, length, factor) {
  const a = atr(bars, length),
    t = tr(bars);
  const up = new Array(bars.length).fill(N),
    down = new Array(bars.length).fill(N);
  let max = N,
    min = N,
    stop = N,
    uptrend = true;
  bars.forEach((b, i) => {
    const m = isNum(a[i]) ? a[i] * factor : t[i];
    max = i ? Math.max(max, b.close) : b.close;
    min = i ? Math.min(min, b.close) : b.close;
    stop = !isNum(stop)
      ? b.close
      : uptrend
        ? Math.max(stop, max - m)
        : Math.min(stop, min + m);
    const was = uptrend;
    uptrend = b.close - stop >= 0;
    if (uptrend !== was) {
      max = min = b.close;
      stop = uptrend ? max - m : min + m;
    }
    (uptrend ? up : down)[i] = stop;
  });
  return { up, down };
}

// Zig Zag: follow the current leg's extreme and call it a pivot once price has reversed `deviation` percent from it,
// provided the extreme is at least `depth` bars after the previous pivot. A move through the previous pivot's
// price before that happens means the pivot was not the end of its swing, so it moves to the new extreme.
// The line runs straight between pivots and the unconfirmed last leg ends at its latest extreme.
function zigzagOf(bars, deviation, depth) {
  const n = bars.length,
    out = new Array(n).fill(N),
    dev = deviation / 100,
    piv = []; // confirmed pivots { i, price }, alternating high and low
  let dir = 0, // 0 no leg yet, 1 rising (tracking the high), -1 falling (tracking the low)
    ext = 0, // bar of the current leg's extreme
    hiI = 0,
    loI = 0; // running high and low while no leg has been confirmed
  for (let i = 1; i < n; i++) {
    const b = bars[i];
    if (dir === 0) {
      if (b.high > bars[hiI].high) hiI = i;
      if (b.low < bars[loI].low) loI = i;
      if (i > hiI && b.low <= bars[hiI].high * (1 - dev)) {
        piv.push({ i: hiI, price: bars[hiI].high });
        dir = -1;
        ext = i;
      } else if (i > loI && b.high >= bars[loI].low * (1 + dev)) {
        piv.push({ i: loI, price: bars[loI].low });
        dir = 1;
        ext = i;
      }
      continue;
    }
    const last = piv[piv.length - 1];
    if (dir === 1) {
      if (b.high > bars[ext].high) ext = i;
      else if (b.low <= bars[ext].high * (1 - dev) && ext - last.i >= depth) {
        piv.push({ i: ext, price: bars[ext].high });
        dir = -1;
        ext = i;
      } else if (b.low < last.price) {
        piv[piv.length - 1] = { i, price: b.low };
        ext = i;
      }
    } else if (b.low < bars[ext].low) ext = i;
    else if (b.high >= bars[ext].low * (1 + dev) && ext - last.i >= depth) {
      piv.push({ i: ext, price: bars[ext].low });
      dir = 1;
      ext = i;
    } else if (b.high > last.price) {
      piv[piv.length - 1] = { i, price: b.high };
      ext = i;
    }
  }
  if (dir !== 0 && ext > piv[piv.length - 1].i)
    piv.push({
      i: ext,
      price: dir === 1 ? bars[ext].high : bars[ext].low,
    });
  piv.forEach((a, k) => {
    out[a.i] = a.price;
    const b = piv[k + 1];
    if (b)
      for (let i = a.i + 1; i < b.i; i++)
        out[i] = a.price + ((b.price - a.price) * (i - a.i)) / (b.i - a.i);
  });
  return out;
}

function pivotsOf(bars, period) {
  let per = period;
  if (per === "auto") {
    const step = bars.length > 1 ? bars[1].time - bars[0].time : 86400;
    per =
      step <= 900
        ? "day"
        : step < 86400
          ? "week"
          : step < 7 * 86400
            ? "month"
            : "year";
  }
  const keys = ["p", "r1", "s1", "r2", "s2", "r3", "s3"];
  const out = Object.fromEntries(
    keys.map((k) => [k, new Array(bars.length).fill(N)]),
  );
  const colorsBreak = new Array(bars.length).fill(false);
  let key = null,
    cur = null,
    prev = null;
  bars.forEach((b, i) => {
    const k = periodKey(b.time, per);
    if (k !== key) {
      if (cur) prev = cur;
      cur = { h: b.high, l: b.low, c: b.close };
      key = k;
      colorsBreak[i] = true;
    } else {
      cur.h = Math.max(cur.h, b.high);
      cur.l = Math.min(cur.l, b.low);
      cur.c = b.close;
    }
    if (prev) {
      const P = (prev.h + prev.l + prev.c) / 3;
      out.p[i] = P;
      out.r1[i] = 2 * P - prev.l;
      out.s1[i] = 2 * P - prev.h;
      out.r2[i] = P + (prev.h - prev.l);
      out.s2[i] = P - (prev.h - prev.l);
      out.r3[i] = prev.h + 2 * (P - prev.l);
      out.s3[i] = prev.l - 2 * (prev.h - P);
    }
  });
  return { ...out, breaks: colorsBreak };
}

// ---------- settings box layout ----------
// How each indicator's settings are laid out, in TradingView's wording. It only sets the `group`,
// `inline`, `label` and `tooltip` of inputs that already exist: keys, types, defaults and the order of
// the inputs never change here, so saved charts, alerts and strategies keep working.
// "Section: key key a+b" puts those inputs under one header; keys joined with + share one row.
const LAYOUT = {
  alma: ["Calculation: length source", "Gaussian Filter: offset sigma"],
  macross: ["Moving Averages: fast+slow type", "Calculation: source"],
  avwap: ["Settings: anchor source", "Bands Settings: showBand1+band1 showBand2+band2"],
  bb: ["Basis: length source", "Bands: mult"],
  bbpb: ["Basis: length source", "Bands: mult"],
  bbw: ["Basis: length source", "Bands: mult"],
  bbtrend: ["Basis: short long", "Bands: mult"],
  kc: ["Channel: length source mult", "ATR: atrLength"],
  envelope: ["Basis: length source", "Envelope: percent"],
  rsi: ["RSI Settings: length source", "Smoothing: showMa+maLength"],
  rsibars: ["RSI Settings: length source", "Zones: z1 z2 z3 z4 z5"],
  crsi: ["Calculation: rsiLength streakLength rankLength"],
  stoch: ["Stochastic: k+smoothK d"],
  stochrsi: ["Stochastic: smoothK+smoothD stochLength", "RSI: rsiLength source"],
  macd: ["Calculation: fast slow source", "Signal Line: signal"],
  uo: ["Lengths: fast middle slow"],
  tsi: ["Calculation: long short", "Signal Line: signal"],
  smiergodic: ["Calculation: long short", "Signal Line: signal"],
  ppo: ["Calculation: fast slow source", "Signal Line: signal"],
  coppock: ["Calculation: wma long short"],
  kst: ["Rate of Change: roc1 roc2 roc3 roc4", "Smoothing: sma1 sma2 sma3 sma4", "Signal Line: signal"],
  psar: ["Calculation: start inc max"],
  cks: ["ATR: p x", "Stop: q"],
  ichimoku: ["Lengths: conversion base spanB", "Offset: displacement"],
  alligator: ["Jaw: jawLength+jawOffset", "Teeth: teethLength+teethOffset", "Lips: lipsLength+lipsOffset"],
  keylevels: ["Levels: period showOpen", "Sessions: sessions"],
  volume: [": showMa+maLength"],
  kvo: ["Calculation: fast slow", "Signal Line: signal"],
  markov: ["Regime: lookback threshold", "History: minHistory"],
  vpvr: ["Layout: rows width", "Layout: placement", "Volume: valueArea"],
  svp: ["Session: period", "Layout: rows width", "Volume: valueArea"],
  frvp: ["Range: from to", "Layout: rows width", "Volume: valueArea"],
  pivotshl: [": left+right"],
};
const LABELS = {
  macross: { fast: "Fast Length", slow: "Slow Length", type: "MA Type" },
  bbtrend: { short: "Short Length", long: "Long Length" },
  kc: { atrLength: "ATR Length" },
  rvi: { length: "StdDev Length", smoothing: "Smoothing Length" },
  rsi: { length: "RSI Length" },
  rsibars: { length: "RSI Length" },
  crsi: { rsiLength: "RSI Length", streakLength: "UpDown Length", rankLength: "ROC Length" },
  stoch: { k: "%K Length", smoothK: "%K Smoothing", d: "%D Smoothing" },
  stochrsi: { smoothK: "K", smoothD: "D", rsiLength: "RSI Length", stochLength: "Stochastic Length" },
  macd: { fast: "Fast Length", slow: "Slow Length", signal: "Signal Smoothing" },
  uo: { fast: "Fast Length", middle: "Middle Length", slow: "Slow Length" },
  tsi: { long: "Long Length", short: "Short Length", signal: "Signal Length" },
  smiergodic: { long: "Long Length", short: "Short Length", signal: "Signal Length" },
  ppo: { fast: "Fast Length", slow: "Slow Length", signal: "Signal Length" },
  coppock: { wma: "WMA Length", long: "Long RoC Length", short: "Short RoC Length" },
  kst: {
    roc1: "ROC Length #1", roc2: "ROC Length #2", roc3: "ROC Length #3", roc4: "ROC Length #4",
    sma1: "SMA Length #1", sma2: "SMA Length #2", sma3: "SMA Length #3", sma4: "SMA Length #4",
    signal: "Signal Line Length",
  },
  dmi: { diLength: "DI Length", adxSmoothing: "ADX Smoothing" },
  adx: { diLength: "DI Length", adxSmoothing: "ADX Smoothing" },
  psar: { start: "Start", inc: "Increment", max: "Maximum" },
  supertrend: { atrLength: "ATR Length" },
  ichimoku: { conversion: "Conversion Line Length", base: "Base Line Length", spanB: "Leading Span B Length", displacement: "Lagging Span Offset" },
  alligator: { jawLength: "Length", jawOffset: "Offset", teethLength: "Length", teethOffset: "Offset", lipsLength: "Length", lipsOffset: "Offset" },
  pivotshl: { left: "Bars Left", right: "Bars Right" },
  chaikinosc: { fast: "Fast Length", slow: "Slow Length" },
  kvo: { fast: "Fast Length", slow: "Slow Length", signal: "Signal Length" },
  volosc: { short: "Short Length", long: "Long Length" },
  vpvr: { valueArea: "Value Area Volume %" },
  svp: { valueArea: "Value Area Volume %" },
  frvp: { valueArea: "Value Area Volume %" },
};
const TIPS = {
  alma: { offset: "Where the weights are centred, from 0 to 1. Higher reacts faster.", sigma: "How sharp the weighting curve is. Higher is smoother." },
  avwap: {
    showBand1: "Bands are volume-weighted standard deviations around the VWAP. Untick one, or set its width to 0, to hide it.",
    showBand2: "Bands are volume-weighted standard deviations around the VWAP. Untick one, or set its width to 0, to hide it.",
  },
  bbtrend: { short: "The faster Bollinger Band set.", long: "The slower Bollinger Band set." },
  rsi: { showMa: "A simple moving average of the RSI line. Untick it, or set its length to 0, to hide it." },
  rsibars: { z1: "Each candle takes the colour of the zone its RSI closed in. Zones 1 to 5 are the upper limits, anything above zone 5's limit is zone 6." },
  crsi: { streakLength: "RSI length of the up/down streak.", rankLength: "How many bars the percent rank of the rate of change looks back." },
  hv: { annual: "Bars per year used to annualise the volatility: 365 for crypto, 252 for stocks on daily bars." },
  dpo: { centered: "Off compares today's close with the average from half a period ago. On shifts the average back onto the bars it was calculated from." },
  psar: { inc: "How much the acceleration factor grows each time a new extreme is reached.", max: "The highest the acceleration factor can get." },
  cks: { p: "Length of the ATR used for the first stops.", x: "How many ATRs away the first stops sit.", q: "How many bars the stops look back." },
  ichimoku: { displacement: "How many bars the cloud is pushed ahead and the lagging span pushed back." },
  pivots: { period: "Auto picks the period from the chart's timeframe." },
  keylevels: { period: "Auto picks the period from the chart's timeframe.", sessions: "Marks the Tokyo, London and New York opens on intraday charts." },
  eom: { divisor: "Scales the raw value down so it fits the pane." },
  volume: { showMa: "A simple moving average of volume. Untick it, or set its length to 0, to hide it." },
  markov: {
    lookback: "Bars used to measure each trailing return.",
    threshold: "A trailing return above this percent counts as bull, below minus this as bear.",
    minHistory: "How many regime changes must be seen before the odds are shown.",
  },
  vpvr: { valueArea: "The share of volume the value area covers." },
  svp: { valueArea: "The share of volume the value area covers." },
  frvp: { valueArea: "The share of volume the value area covers." },
};
function applyLayout() {
  const by = Object.fromEntries(INDICATORS.map((d) => [d.id, d]));
  const patch = {};
  const at = (id, key) => {
    if (!by[id]?.inputs?.some((i) => i.key === key)) throw new Error(`Layout names a missing input: ${id}.${key}`);
    return ((patch[id] ||= {})[key] ||= {});
  };
  for (const [id, sections] of Object.entries(LAYOUT))
    sections.forEach((sec, s) => {
      const group = sec.slice(0, sec.indexOf(":"));
      sec
        .slice(sec.indexOf(":") + 1)
        .trim()
        .split(/\s+/)
        .forEach((tok, t) => {
          for (const key of tok.split("+")) {
            const o = at(id, key);
            if (group) o.group = group;
            if (tok.includes("+")) o.inline = `r${s}_${t}`;
          }
        });
    });
  for (const [id, m] of Object.entries(LABELS)) for (const [key, label] of Object.entries(m)) at(id, key).label = label;
  for (const [id, m] of Object.entries(TIPS)) for (const [key, tooltip] of Object.entries(m)) at(id, key).tooltip = tooltip;
  for (const [id, keys] of Object.entries(patch))
    by[id].inputs = by[id].inputs.map((i) => (keys[i.key] ? { ...i, ...keys[i.key] } : i));
}
applyLayout();

export const BY_ID = Object.fromEntries(INDICATORS.map((d) => [d.id, d]));

// The level lines of an indicator as { index, value, name, color? }. Names come from `label`, or are
// "Upper Band" (highest), "Lower Band" (lowest) and "Middle Band" (numbered when there are several),
// or "Level" when there is only one.
export function levelList(def) {
  const raw = Array.isArray(def?.levels) ? def.levels : [];
  const vals = raw.map((lv) => (typeof lv === "number" ? lv : lv?.value));
  const hi = Math.max(...vals),
    lo = Math.min(...vals);
  const middles = raw.filter((lv, k) => !(typeof lv === "object" && lv?.label) && vals[k] !== hi && vals[k] !== lo).length;
  let mid = 0;
  return raw.map((lv, k) => {
    const o = typeof lv === "number" ? {} : lv || {};
    const v = vals[k];
    const name =
      o.label ||
      (raw.length === 1 ? "Level" : v === hi ? "Upper Band" : v === lo ? "Lower Band" : middles > 1 ? `Middle Band ${++mid}` : "Middle Band");
    return { index: k, value: v, name, color: o.color };
  });
}

export function defaults(id) {
  const def = BY_ID[id];
  return Object.fromEntries((def?.inputs || []).map((i) => [i.key, i.default]));
}

// The other timeframes an indicator wants candles of (its `frames`: a list, or a function of its settings).
export function framesOf(id, params = {}) {
  const f = BY_ID[id]?.frames;
  return (typeof f === "function" ? f({ ...defaults(id), ...params }) : f) || [];
}

// Other symbols it wants candles of (its `symbols`: a list, or a function of its settings).
export function symbolsOf(id, params = {}) {
  const f = BY_ID[id]?.symbols;
  const list = (typeof f === "function" ? f({ ...defaults(id), ...params }) : f) || [];
  return [...new Set(list.filter((s) => typeof s === "string" && s.trim()))].slice(0, 6);
}

// Whether it wants to know about the company or coin (its `company`: true, or a function of its settings).
export function wantsCompany(id, params = {}) {
  const f = BY_ID[id]?.company;
  return !!(typeof f === "function" ? f({ ...defaults(id), ...params }) : f);
}

// Compute an indicator. Unknown params fall back to defaults; returns { outputKey: number[] , markers?, barColors? }.
export function compute(id, bars, params = {}) {
  const def = BY_ID[id];
  if (!def) throw new Error(`Unknown indicator: ${id}`);
  const p = { ...defaults(id), ...params };
  return def.calc(bars, p, ta);
}

// The custom indicator format (docs/custom-indicators.md), checked before an indicator loads, so a
// malformed file is refused with every problem named instead of breaking a chart later.
const INPUT_TYPES = ["int", "float", "select", "source", "time", "color", "bool", "text"];
const LINE_STYLES = ["solid", "dashed", "dotted"];
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const PRICE_FIELDS = [
  "close",
  "open",
  "high",
  "low",
  "hl2",
  "hlc3",
  "ohlc4",
  "hlcc4",
  "volume",
];
const MARKER_POSITIONS = ["aboveBar", "belowBar", "inBar"];
const MARKER_SHAPES = ["arrowUp", "arrowDown", "circle", "square"];
// Where a table can sit in its pane, named like Pine's position.* constants.
export const TABLE_POSITIONS = [
  "top_left",
  "top_center",
  "top_right",
  "middle_left",
  "middle_center",
  "middle_right",
  "bottom_left",
  "bottom_center",
  "bottom_right",
];
const KEY_RE = /^[A-Za-z][A-Za-z0-9_]*$/;

// 300 made-up daily bars, the same every time, for the trial run.
function trialBars(n = 300) {
  const out = [];
  let price = 100,
    seed = 42;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) {
    const open = price;
    price = Math.max(1, price * (1 + (rand() - 0.5) * 0.04));
    const high = Math.max(open, price) * (1 + rand() * 0.01);
    const low = Math.min(open, price) * (1 - rand() * 0.01);
    out.push({
      time: 1577836800 + i * 86400,
      open,
      high,
      low,
      close: price,
      volume: Math.round(1000 + rand() * 9000),
    });
  }
  return out;
}

// Lines, boxes and labels: what's wrong with them, naming the first bad one of each kind.
function drawingProblems(d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) return ["drawings: return { lines: [...], boxes: [...], labels: [...] }"];
  const out = [];
  const num = Number.isFinite;
  const text = (v) => v === undefined || typeof v === "string";
  const width = (w) => w === undefined || (num(w) && w > 0 && w <= 10);
  const style = (s) => s === undefined || LINE_STYLES.includes(s);
  const extend = (e) => e === undefined || ["left", "right", "both"].includes(e);
  const four = (o) => num(o.x1) && num(o.y1) && num(o.x2) && num(o.y2);
  const size = (s) => s === undefined || ["tiny", "small", "normal", "large", "huge"].includes(s);
  const check = (kind, help, ok) => {
    const list = d[kind];
    if (list === undefined) return;
    const k = Array.isArray(list) ? list.findIndex((o) => !o || typeof o !== "object" || !ok(o)) : 0;
    if (k >= 0) out.push(`drawings.${kind}: ${Array.isArray(list) ? `number ${k + 1} isn't right (${JSON.stringify(list[k])?.slice(0, 120)}). ` : ""}Each needs ${help}`);
  };
  check("lines", 'numbers x1, y1, x2, y2 (x is a bar number); color, width (up to 10), style and extend ("left", "right", "both") are optional',
    (l) => four(l) && text(l.color) && width(l.width) && style(l.style) && extend(l.extend));
  check("boxes", "numbers x1, y1, x2, y2; color, border, borderWidth, borderStyle, extend, text, textColor, size and align are optional",
    (b) => four(b) && text(b.color) && text(b.border) && width(b.borderWidth) && style(b.borderStyle) && extend(b.extend) && text(b.text) && text(b.textColor) && size(b.size) && (b.align === undefined || ["left", "center", "right"].includes(b.align)));
  check("labels", 'a number x, a price y (or no y, to hang off the bar), and text; position is "above", "below", "left", "right" or "center", size is tiny to huge, shape is "circle" or "square"',
    (l) => num(l.x) && (l.y == null || num(l.y)) && text(l.text) && text(l.color) && text(l.bg) && size(l.size) && (l.align === undefined || ["left", "center", "right"].includes(l.align)) &&
      (l.position === undefined || ["above", "below", "left", "right", "center"].includes(l.position)) && (l.shape === undefined || ["circle", "square"].includes(l.shape)));
  return out;
}

export function indicatorProblems(def, { run = true } = {}) {
  const problems = [];
  if (!def || typeof def !== "object" || Array.isArray(def))
    return [
      "the file must `export default { name, calc(bars, p, ta) { ... } }`",
    ];
  if (typeof def.name !== "string" || !def.name.trim())
    problems.push("it needs a `name` (text)");
  else if (def.name.length > 80)
    problems.push("its `name` is longer than 80 characters");
  if (typeof def.calc !== "function")
    problems.push("it needs a `calc(bars, p, ta)` function");
  if (def.overlay !== undefined && typeof def.overlay !== "boolean")
    problems.push("`overlay` must be true or false");

  const inputs = def.inputs ?? [];
  const seen = new Set();
  if (!Array.isArray(inputs)) problems.push("`inputs` must be a list");
  else
    inputs.forEach((inp, k) => {
      const at = `input ${typeof inp?.key === "string" ? `"${inp.key}"` : k + 1}`;
      if (!inp || typeof inp !== "object")
        return problems.push(
          `${at}: must be an object like { key, type, default }`,
        );
      if (typeof inp.key !== "string" || !KEY_RE.test(inp.key))
        problems.push(
          `${at}: \`key\` must be letters, digits or _ and start with a letter`,
        );
      else if (seen.has(inp.key)) problems.push(`${at}: the key is used twice`);
      seen.add(inp.key);
      if (!INPUT_TYPES.includes(inp.type))
        return problems.push(
          `${at}: \`type\` must be one of ${INPUT_TYPES.join(", ")}`,
        );
      const d = inp.default;
      for (const t of ["group", "inline", "tooltip"])
        if (inp[t] !== undefined && typeof inp[t] !== "string")
          problems.push(`${at}: \`${t}\` must be text`);
      if (inp.type === "bool" && typeof d !== "boolean")
        problems.push(`${at}: a bool input needs a true or false default`);
      if (inp.type === "text" && !(typeof d === "string" && d.length <= 200))
        problems.push(`${at}: a text input's default is text, up to 200 characters`);
      if (inp.type === "int" && !Number.isInteger(d))
        problems.push(`${at}: an int input needs a whole-number default`);
      if (inp.type === "float" && !Number.isFinite(d))
        problems.push(`${at}: a float input needs a number default`);
      if (inp.type === "time" && !(Number.isFinite(d) && d >= 0))
        problems.push(
          `${at}: a time input's default is a bar time in seconds, or 0`,
        );
      if (inp.type === "color" && !(typeof d === "string" && HEX_COLOR.test(d)))
        problems.push(`${at}: a color input's default is a colour like #2962ff`);
      if (inp.type === "select") {
        if (
          !Array.isArray(inp.options) ||
          !inp.options.length ||
          !inp.options.every((o) => typeof o === "string")
        )
          problems.push(
            `${at}: a select input needs \`options\`, a list of text choices`,
          );
        else if (!inp.options.includes(d))
          problems.push(`${at}: its default must be one of its options`);
      }
      if (inp.type === "source") {
        if (inp.key !== "source")
          problems.push(`${at}: a source input's key must be "source"`);
        if (!PRICE_FIELDS.includes(d))
          problems.push(
            `${at}: a source input's default must be one of ${PRICE_FIELDS.join(", ")}`,
          );
      }
      for (const m of ["min", "max"])
        if (inp[m] !== undefined && !Number.isFinite(inp[m]))
          problems.push(`${at}: \`${m}\` must be a number`);
    });

  const outputs = def.outputs;
  const outKeys = new Set();
  // An empty list is fine: some indicators only draw vertical lines, markers or a table.
  if (!Array.isArray(outputs)) problems.push("`outputs` must be a list");
  else
    outputs.forEach((o, k) => {
      const at = `output ${typeof o?.key === "string" ? `"${o.key}"` : k + 1}`;
      if (!o || typeof o !== "object")
        return problems.push(
          `${at}: must be an object like { key, kind, color }`,
        );
      if (typeof o.key !== "string" || !KEY_RE.test(o.key))
        problems.push(
          `${at}: \`key\` must be letters, digits or _ and start with a letter`,
        );
      else if (outKeys.has(o.key))
        problems.push(`${at}: the key is used twice`);
      outKeys.add(o.key);
      if (o.kind !== undefined && !["line", "histogram"].includes(o.kind))
        problems.push(`${at}: \`kind\` must be "line" or "histogram"`);
      if (o.color !== undefined && (typeof o.color !== "string" || !o.color.trim()))
        problems.push(`${at}: \`color\` must be a colour like #2962ff`);
      if (o.signal !== undefined && typeof o.signal !== "boolean")
        problems.push(`${at}: \`signal\` must be true or false`);
      if (o.overlay !== undefined && typeof o.overlay !== "boolean")
        problems.push(`${at}: \`overlay\` must be true or false`);
      if (
        o.lineWidth !== undefined &&
        !(Number.isInteger(o.lineWidth) && o.lineWidth >= 1 && o.lineWidth <= 4)
      )
        problems.push(`${at}: \`lineWidth\` must be 1, 2, 3 or 4`);
    });
  // The timeframe it starts on when added to a chart, one of the settings box's choices.
  if (def.timeframe !== undefined && !["5m", "15m", "1h", "4h", "1D", "1W", "1M"].includes(def.timeframe))
    problems.push('`timeframe` must be "5m", "15m", "1h", "4h", "1D", "1W" or "1M"');
  // Other timeframes it wants candles of, like ["1W", "4h"], or a function of its settings.
  if (def.frames !== undefined && !problems.length) {
    let f = def.frames;
    try {
      if (typeof f === "function") f = f(Object.fromEntries(inputs.map((i) => [i.key, i.default])));
    } catch {
      f = null;
    }
    if (!Array.isArray(f) || !f.every((tf) => /^\d*[smhDWM]$/.test(tf)))
      problems.push('`frames` must be a list of timeframes like ["1W", "4h"], or a function of the settings that returns one');
  }
  // Other symbols it wants candles of, like ["BINANCE:ETHUSDT"], or a function of its settings.
  if (def.symbols !== undefined && !problems.length) {
    let f = def.symbols;
    try {
      if (typeof f === "function") f = f({ ...Object.fromEntries(inputs.map((i) => [i.key, i.default])), chartSymbol: "BINANCE:BTCUSDT" });
    } catch {
      f = null;
    }
    if (!Array.isArray(f) || !f.every((s) => typeof s === "string"))
      problems.push('`symbols` must be a list like ["BINANCE:ETHUSDT"], or a function of the settings that returns one');
  }
  if (def.company !== undefined && !["boolean", "function"].includes(typeof def.company))
    problems.push("`company` must be true, false or a function of the settings");
  // A level is a number, or { value, label?, color? } for a named or coloured line.
  if (def.levels !== undefined) {
    const shape = "`levels` must be a list of numbers or { value, label, color } objects";
    if (!Array.isArray(def.levels)) problems.push(shape);
    else
      def.levels.forEach((lv, k) => {
        const at = "level " + (k + 1);
        if (Number.isFinite(lv)) return;
        if (!lv || typeof lv !== "object" || Array.isArray(lv))
          return problems.push(shape + ": " + at + " is neither");
        if (!Number.isFinite(lv.value))
          problems.push(at + ": `value` must be a number, like { value: 70, label: \"Overbought\" }");
        if (lv.label !== undefined && typeof lv.label !== "string")
          problems.push(at + ": `label` must be text");
        if (lv.color !== undefined && !(typeof lv.color === "string" && HEX_COLOR.test(lv.color)))
          problems.push(at + ": `color` must be a colour like #2962ff");
      });
  }

  // A trial run on test bars: calc must return one value per bar for every output.
  if (run && !problems.length) {
    const bars = trialBars();
    const p = Object.fromEntries(inputs.map((i) => [i.key, i.default]));
    let res;
    try {
      res = def.calc(bars, p, ta);
    } catch (e) {
      problems.push(`calc() stopped with an error on test bars: ${e.message}`);
    }
    if (!problems.length) {
      if (!res || typeof res !== "object")
        problems.push("calc() must return an object, like { value: [...] }");
      else {
        for (const o of outputs) {
          const v = res[o.key];
          if (!Array.isArray(v))
            problems.push(
              `output "${o.key}": calc() returned no list for it. Return { ${o.key}: [...] }`,
            );
          else if (v.length !== bars.length)
            problems.push(
              `output "${o.key}": calc() returned ${v.length} values, but there are ${bars.length} bars. Return one value per bar (NaN where there isn't one)`,
            );
          else if (v.some((x) => x != null && typeof x !== "number"))
            problems.push(
              `output "${o.key}": every value must be a number (or NaN/null)`,
            );
        }
        if (
          res.barColors !== undefined &&
          !(
            Array.isArray(res.barColors) &&
            res.barColors.length === bars.length &&
            res.barColors.every((c) => c == null || typeof c === "string")
          )
        )
          problems.push(
            `barColors: return one colour per bar (${bars.length}), like "#26a69a", or null to keep a bar's normal colour`,
          );
        if (res.markers !== undefined) {
          const ok =
            Array.isArray(res.markers) &&
            res.markers.every(
              (m) =>
                m &&
                Number.isFinite(m.time) &&
                MARKER_POSITIONS.includes(m.position) &&
                MARKER_SHAPES.includes(m.shape),
            );
          if (!ok)
            problems.push(
              `markers: each needs a time in seconds, a position (${MARKER_POSITIONS.join(", ")}) and a shape (${MARKER_SHAPES.join(", ")})`,
            );
        }
        // Pine's plot(color = series): one colour per bar for a line output.
        if (res.lineColors !== undefined) {
          const ok =
            res.lineColors &&
            typeof res.lineColors === "object" &&
            Object.entries(res.lineColors).every(
              ([k, v]) =>
                outKeys.has(k) &&
                Array.isArray(v) &&
                v.length === bars.length &&
                v.every((c) => c == null || typeof c === "string"),
            );
          if (!ok)
            problems.push(
              `lineColors: return { outputKey: [one colour per bar (${bars.length}), or null] } for line outputs`,
            );
        }
        // Script-side line look and axis titles; the user's Style tab still wins.
        if (res.styles !== undefined) {
          const ok =
            res.styles &&
            typeof res.styles === "object" &&
            Object.entries(res.styles).every(
              ([k, v]) =>
                outKeys.has(k) &&
                v &&
                typeof v === "object" &&
                (v.width === undefined ||
                  (Number.isInteger(v.width) && v.width >= 1 && v.width <= 4)) &&
                (v.style === undefined || LINE_STYLES.includes(v.style)),
            );
          if (!ok)
            problems.push(
              `styles: return { outputKey: { width: 1-4, style: "solid" | "dashed" | "dotted" } } naming your outputs`,
            );
        }
        if (res.titles !== undefined) {
          const ok =
            res.titles &&
            typeof res.titles === "object" &&
            Object.entries(res.titles).every(
              ([k, v]) => outKeys.has(k) && typeof v === "string",
            );
          if (!ok)
            problems.push(
              "titles: return { outputKey: 'text' } naming your outputs",
            );
        }
        // Pine's fill(plot1, plot2): a shaded band between two outputs.
        if (res.fills !== undefined) {
          const ok =
            Array.isArray(res.fills) &&
            res.fills.every(
              (f) =>
                f &&
                outKeys.has(f.from) &&
                outKeys.has(f.to) &&
                (f.color === undefined || typeof f.color === "string"),
            );
          if (!ok)
            problems.push(
              'fills: return a list like [{ from: "upper", to: "lower", color: "rgba(41,98,255,0.2)" }] naming two of your outputs',
            );
        }
        // Pine's bgcolor(): a tint behind each bar.
        if (
          res.bgColors !== undefined &&
          !(
            Array.isArray(res.bgColors) &&
            res.bgColors.length === bars.length &&
            res.bgColors.every((c) => c == null || typeof c === "string")
          )
        )
          problems.push(
            `bgColors: return one colour per bar (${bars.length}), like "rgba(8,153,129,0.08)", or null for no tint`,
          );
        if (
          res.priceBgColors !== undefined &&
          !(
            Array.isArray(res.priceBgColors) &&
            res.priceBgColors.length === bars.length &&
            res.priceBgColors.every((c) => c == null || typeof c === "string")
          )
        )
          problems.push(`priceBgColors: return one colour per bar (${bars.length}) for the price chart, or null for no tint`);
        // Pine's line.new, box.new and label.new.
        if (res.drawings !== undefined) problems.push(...drawingProblems(res.drawings));
        // Pine's line.new(extend = extend.both) on one bar: a vertical line down the price chart.
        if (
          res.vlines !== undefined &&
          !(
            Array.isArray(res.vlines) &&
            res.vlines.every(
              (l) =>
                l &&
                Number.isFinite(l.time) &&
                (l.ahead === undefined || (Number.isFinite(l.ahead) && l.ahead >= 0)) &&
                (l.color === undefined || typeof l.color === "string") &&
                (l.width === undefined || (Number.isInteger(l.width) && l.width >= 1 && l.width <= 10)) &&
                (l.style === undefined || LINE_STYLES.includes(l.style)),
            )
          )
        )
          problems.push(
            'vlines: return a list like [{ time: bars[i].time, color: "rgba(76,175,80,0.5)", width: 1, style: "dotted" }]; width is 1 to 10, style is solid, dashed or dotted, and ahead (optional) is how many bars further right',
          );
        // Pine's table: an information box pinned to a corner of the pane.
        if (res.tables !== undefined) {
          const cellOk = (c) =>
            c == null ||
            typeof c === "string" ||
            typeof c === "number" ||
            (typeof c === "object" &&
              !Array.isArray(c) &&
              (c.color === undefined || typeof c.color === "string") &&
              (c.bg === undefined || typeof c.bg === "string"));
          const ok =
            Array.isArray(res.tables) &&
            res.tables.every(
              (t) =>
                t &&
                (t.position === undefined || TABLE_POSITIONS.includes(t.position)) &&
                (t.pane === undefined || t.pane === "price") &&
                Array.isArray(t.rows) &&
                t.rows.every((r) => Array.isArray(r) && r.every(cellOk)),
            );
          if (!ok)
            problems.push(
              `tables: return [{ position: "top_right", rows: [["Stage", { text: "2", color: "#fff", bg: "#089981" }]] }]. position is one of ${TABLE_POSITIONS.join(", ")}`,
            );
        }
      }
    }
  }
  return problems;
}

export function validateIndicator(def, opts) {
  const problems = indicatorProblems(def, opts);
  if (problems.length)
    throw new Error(
      `This indicator doesn't follow the format (docs/custom-indicators.md):\n- ${problems.join("\n- ")}`,
    );
  return def;
}

// Custom indicators (files in /custom) register here. calc(bars, params, ta) gets the helpers.
// Each one is checked against the format first, so a malformed file is refused with its problems listed.
export function registerIndicator(def) {
  if (!def?.id) throw new Error("A custom indicator needs an id");
  const full = {
    group: "Custom",
    overlay: true,
    inputs: [],
    outputs: [
      {
        key: "value",
        label: def.name || def.id,
        kind: "line",
        color: "#ff9800",
      },
    ],
    ...def,
  };
  validateIndicator(full);
  const i = INDICATORS.findIndex((d) => d.id === full.id);
  if (i >= 0) INDICATORS[i] = full;
  else INDICATORS.push(full);
  BY_ID[full.id] = full;
  return full;
}

// Helpers exposed to custom indicator scripts as `ta`.
export const ta = {
  sma,
  ema,
  rma,
  wma,
  vwma,
  hma,
  dema,
  tema,
  alma,
  linreg,
  stdev,
  dev,
  highest,
  lowest,
  change,
  sum,
  rsi: rsiOf,
  atr,
  tr,
  crossover,
  crossunder,
  compute,
  source,
  macd: (s, fast = 12, slow = 26, signal = 9) =>
    macdFrom(s, { fast, slow, signal }),
  supertrend: (bars, factor = 3, len = 10) => supertrendOf(bars, factor, len),
  psar: (bars, start = 0.02, inc = 0.02, max = 0.2) =>
    psarOf(bars, start, inc, max),
  dmi: (bars, diLen = 14, adxLen = 14) => dmiOf(bars, diLen, adxLen),
  resample,
  bucketStart,
  barClose,
  tfSeconds: (tf) => parseTf(tf).seconds,
};
