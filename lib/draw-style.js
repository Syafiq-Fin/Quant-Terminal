// What a drawing looks like and where it shows. A drawing only stores what was changed;
// everything else comes from the defaults for its tool.

export const STYLE_KEYS = ["color", "width", "dash", "fill", "fillColor", "mid", "midColor", "midDash", "extend", "textColor", "textSize", "bold", "italic", "alignV", "alignH", "vis", "rr", "math", "levels", "diag", "corners", "arcs", "labels"];

export const GANN = ["gannfan", "gannbox", "gannsquare", "timelines"];
const LINES = ["trend", "ray", "extended", "hline", "hray", "vline", "channel", "rect", "fib", ...GANN];

// The ratios or distances a tool draws. Each can be switched off, changed or given its own colour.
const plain = (values) => values.map((v) => ({ v, on: true }));
const tinted = (values, colours) => values.map((v, i) => ({ v, on: true, c: colours[i] }));
export const DEFAULT_LEVELS = {
  fib: plain([0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618]),
  gannfan: tinted([0.125, 0.25, 1 / 3, 0.5, 1, 2, 3, 4, 8], ["#ff9800", "#089981", "#4caf50", "#00bcd4", "#2962ff", "#9c27b0", "#e91e63", "#f23645", "#787b86"]),
  gannbox: tinted([0, 0.25, 0.382, 0.5, 0.618, 0.75, 1], ["#787b86", "#ff9800", "#00bcd4", "#4caf50", "#089981", "#f23645", "#787b86"]),
  gannsquare: tinted([0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1], Array(9).fill("#787b86")),
  timelines: plain([0, 45, 90, 144, 180, 360]),
};
export const levelsOf = (d) => d.levels || DEFAULT_LEVELS[d.type] || [];
export const can = (type) => ({
  line: LINES.includes(type) || type === "text",
  stroke: LINES.includes(type), // has a width and a line style
  fill: ["rect", "channel", "gannbox", "gannsquare"].includes(type),
  mid: type === "rect" || type === "channel",
  levels: type in DEFAULT_LEVELS,
  extend: ["trend", "ray", "extended", "channel", "rect", "fib"].includes(type),
  math: ["trend", "ray", "extended", "channel", "fib", "gannfan", "gannbox", "gannsquare"].includes(type),
});

export const withAlpha = (hex, a) => hex.slice(0, 7) + Math.round(a * 255).toString(16).padStart(2, "0");

export function styleOf(d) {
  const color = d.color || (d.type === "fib" ? "#787b86" : "#2962ff");
  const base = {
    color,
    width: 1.5,
    dash: "solid",
    fill: can(d.type).fill,
    fillColor: withAlpha(color, d.type === "channel" ? 0.08 : d.type.startsWith("gann") ? 0.06 : 0.12),
    diag: true,
    corners: false,
    arcs: true,
    labels: true,
    mid: false,
    midColor: color,
    midDash: "dashed",
    extend: d.type === "ray" ? "right" : d.type === "extended" ? "both" : "none",
    textColor: d.type === "text" ? "#ffffff" : color,
    textSize: d.type === "text" ? 13 : 14,
    bold: false,
    italic: false,
    alignV: d.type === "rect" ? "middle" : "top",
    alignH: "center",
  };
  for (const k of Object.keys(base)) if (d[k] !== undefined) base[k] = d[k];
  return base;
}

export const dashOf = (dash, width) => (dash === "dashed" ? [4 + width * 2, 3 + width] : dash === "dotted" ? [width, 2 + width] : []);

// Timeframes a drawing can be limited to.
export const VIS_UNITS = [
  ["s", "Seconds", 59],
  ["m", "Minutes", 59],
  ["h", "Hours", 24],
  ["D", "Days", 366],
  ["W", "Weeks", 52],
  ["M", "Months", 12],
];

export function visibleOn(d, tf) {
  if (!d.vis || !tf) return true;
  const m = /^(\d+)?([smhDWM])$/.exec(tf);
  if (!m) return true;
  const rule = d.vis[m[2]];
  if (!rule) return true;
  const n = Number(m[1] || 1);
  return rule.on !== false && n >= (rule.from ?? 1) && n <= (rule.to ?? 1e9);
}
