// This code is subject to the terms of the Mozilla Public License 2.0 at https://mozilla.org/MPL/2.0/
//
// WEINSTEIN STAGE ANALYSIS: Stan Weinstein's four stages, read from a 30-week moving average.
// Converted from the Pine Script v6 "Weinstein Stage Analysis Dashboard" (from Vela by LuxAlgo).
//
//   Stage 1  Basing     the average goes flat after a decline
//   Stage 2  Advancing  the average rises and price is above it
//   Stage 3  Topping    the average goes flat after an advance
//   Stage 4  Declining  the average falls and price is below it
//   Anything else is a transition.
//
// "Flat" means the average moved less than the flat threshold (in %) over the slope lookback.
// The line takes the stage colour, the background can be tinted by stage, and a dashboard shows
// the latest bar's stage, where price sits against the average, its slope and the volume.
//
// Made for WEEKLY charts. On a daily chart, set Timeframe to 1W at the bottom of the Inputs tab
// so the 30 bars are 30 weeks. Educational tool only, not financial advice.

const STAGE_NAMES = ["Transition / unclear", "Stage 1 — Basing", "Stage 2 — Advancing", "Stage 3 — Topping", "Stage 4 — Declining"];
const POSITIONS = { "Top right": "top_right", "Bottom right": "bottom_right", "Bottom left": "bottom_left", "Top left": "top_left" };

const rgba = (hex, alpha) => {
  const n = parseInt(String(hex).slice(1, 7), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
};
// Pine's "#.##": up to two decimals, no trailing zeros.
const num = (x) => String(+x.toFixed(2));

export default {
  name: "Weinstein Stage Analysis (Weinstein Stages)",
  overlay: true,
  inputs: [
    { key: "maLength", label: "Moving average length", type: "int", default: 30, min: 10, max: 60, group: "Stage Rules", tooltip: "Weeks used for the long-term Weinstein trend average." },
    { key: "slopeLookback", label: "Slope lookback (weeks)", type: "int", default: 4, min: 1, max: 12, group: "Stage Rules", tooltip: "Bars used to measure the current and preceding average slope. Use on a weekly chart." },
    { key: "flatThreshold", label: "Flat slope threshold (%)", type: "float", default: 0.25, min: 0.01, max: 3, group: "Stage Rules", tooltip: "Absolute percentage change over the slope lookback treated as a flat average." },
    { key: "volumeLength", label: "Volume average length", type: "int", default: 30, min: 5, max: 100, group: "Stage Rules", tooltip: "Weeks used to calculate the volume ratio shown in the dashboard." },
    { key: "showBg", label: "Tint chart by stage", type: "bool", default: false, group: "Stage Rules", tooltip: "Lightly tint the chart background according to the classified stage." },
    { key: "showDashboard", label: "Show dashboard", type: "bool", default: true, group: "Dashboard" },
    { key: "position", label: "Position", type: "select", options: Object.keys(POSITIONS), default: "Top right", legend: false, group: "Dashboard" },
    { key: "stage1Color", label: "Stage 1 — Basing", type: "color", default: "#5b9cf6", group: "Style", tooltip: "Color for a flattening average following a decline." },
    { key: "stage2Color", label: "Stage 2 — Advancing", type: "color", default: "#089981", group: "Style", tooltip: "Color for a rising average with price above it." },
    { key: "stage3Color", label: "Stage 3 — Topping", type: "color", default: "#ff9800", group: "Style", tooltip: "Color for a flattening average following an advance." },
    { key: "stage4Color", label: "Stage 4 — Declining", type: "color", default: "#f23645", group: "Style", tooltip: "Color for a falling average with price below it." },
    { key: "transitionColor", label: "Transition / unclear", type: "color", default: "#9196a0", group: "Style", tooltip: "Color when price and average slope do not yet meet a stage rule." },
  ],
  outputs: [{ key: "trend", label: "Trend average", color: "#9196a0", lineWidth: 2 }],
  calc(bars, p, ta) {
    const n = bars.length;
    const close = ta.source(bars, "close");
    const volume = ta.source(bars, "volume");
    const avg = ta.sma(close, p.maLength);
    const avgVolume = ta.sma(volume, p.volumeLength);
    const lb = p.slopeLookback, flat = p.flatThreshold;
    const pct = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && b !== 0 ? ((a - b) / b) * 100 : NaN);
    const palette = [p.transitionColor, p.stage1Color, p.stage2Color, p.stage3Color, p.stage4Color];

    const stage = new Array(n).fill(0);
    const slope = new Array(n).fill(NaN);
    const lineColors = new Array(n).fill(null);
    const bgColors = new Array(n).fill(null);
    for (let i = 0; i < n; i++) {
      // Comparisons with NaN are false, like Pine's na, so bars without enough history are stage 0.
      const cur = i >= lb ? pct(avg[i], avg[i - lb]) : NaN;
      const before = i >= 2 * lb ? pct(avg[i - lb], avg[i - 2 * lb]) : NaN;
      const rising = cur > flat, falling = cur < -flat;
      const isFlat = Number.isFinite(cur) && !rising && !falling;
      const c = close[i], a = avg[i];
      stage[i] = rising && c > a ? 2 : falling && c < a ? 4 : isFlat && before < -flat ? 1 : isFlat && before > flat ? 3 : 0;
      slope[i] = cur;
      if (!Number.isFinite(a)) continue;
      lineColors[i] = palette[stage[i]];
      if (p.showBg) bgColors[i] = rgba(palette[stage[i]], 0.08);
    }

    const out = { trend: avg, lineColors: { trend: lineColors }, bgColors };
    if (!p.showDashboard || !n) return out;

    // The dashboard describes the latest bar.
    let step = Infinity; // the smallest gap between early bars is the bar size
    for (let i = 1; i < Math.min(n, 12); i++) step = Math.min(step, bars[i].time - bars[i - 1].time);
    const weekly = step >= 7 * 86400 && step < 28 * 86400;
    const frame = weekly ? "WEEKLY" : step >= 28 * 86400 ? "MONTHLY" : step >= 86400 ? "DAILY" : "INTRADAY";
    const last = n - 1, s = stage[last], a = avg[last], c = close[last], sl = slope[last];
    const ratio = avgVolume[last] ? volume[last] / avgVolume[last] : NaN;
    const muted = "#9196a0";
    out.tables = [
      {
        position: POSITIONS[p.position] || "top_right",
        rows: [
          ["WEINSTEIN STAGE", { text: weekly ? frame : `${frame} · made for weekly`, color: muted }],
          [{ text: "Current stage", color: muted }, { text: STAGE_NAMES[s], color: "#ffffff", bg: rgba(palette[s], 0.85) }],
          [{ text: "Price vs average", color: muted }, !Number.isFinite(a) ? "Waiting for history" : c > a ? "Above average" : c < a ? "Below average" : "At average"],
          [{ text: "Average slope", color: muted }, Number.isFinite(sl) ? `${sl > 0 ? "+" : ""}${num(sl)}%` : "Waiting for history"],
          [{ text: weekly ? "Weekly volume" : "Volume", color: muted }, Number.isFinite(ratio) ? `${num(ratio)}× average` : "Not available"],
          [{ text: "Rule basis", color: muted }, `${p.maLength}-${weekly ? "week" : "bar"} SMA`],
        ],
      },
    ];
    return out;
  },
};
