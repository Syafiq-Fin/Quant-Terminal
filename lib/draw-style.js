// What a drawing looks like and where it shows. A drawing only stores what was changed;
// everything else comes from the defaults for its tool.

export const STYLE_KEYS = ["color", "width", "dash", "fill", "fillColor", "mid", "midColor", "midDash", "extend", "textColor", "textSize", "bold", "italic", "alignV", "alignH", "vis", "rr", "math"];

const LINES = ["trend", "ray", "extended", "hline", "hray", "vline", "channel", "rect", "fib"];
export const can = (type) => ({
  line: LINES.includes(type) || type === "text",
  stroke: LINES.includes(type), // has a width and a line style
  fill: type === "rect" || type === "channel",
  extend: ["trend", "ray", "extended", "channel", "rect", "fib"].includes(type),
  math: ["trend", "ray", "extended", "channel", "fib"].includes(type),
});

export const withAlpha = (hex, a) => hex.slice(0, 7) + Math.round(a * 255).toString(16).padStart(2, "0");

export function styleOf(d) {
  const color = d.color || (d.type === "fib" ? "#787b86" : "#2962ff");
  const base = {
    color,
    width: 1.5,
    dash: "solid",
    fill: can(d.type).fill,
    fillColor: withAlpha(color, d.type === "channel" ? 0.08 : 0.12),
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
