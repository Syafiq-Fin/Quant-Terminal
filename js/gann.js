// Gann fan, box, square and time lines. Everything is measured in candles along time and in
// price (arithmetic) or log price (log) upward, so a ratio means price per candle, not an angle
// on the screen: it keeps its meaning at any zoom or timeframe.
import { levelsOf, styleOf, dashOf } from "../lib/draw-style.js";
import { toV, fromV, mathFor } from "../lib/draw-math.js";

const FRACTIONS = { 0.125: "1/8", 0.25: "1/4", 0.5: "1/2", 1: "1/1", 2: "2/1", 3: "3/1", 4: "4/1", 8: "8/1" };
export const ratioName = (k) => (Math.abs(k - 1 / 3) < 0.002 ? "1/3" : FRACTIONS[k] || String(+k.toFixed(3)));

// The lines and words of one drawing, in pixels. Used both to draw it and to tell if it was touched.
export function gannShapes(layer, d, a, b, size) {
  const pane = layer.pane,
    s = styleOf(d),
    math = mathFor(d, pane.chartMath);
  const levels = levelsOf(d).filter((l) => l.on !== false && Number.isFinite(l.v));
  const lines = [],
    labels = [];
  const i0 = pane.logicalOf(a.time),
    v0 = toV(a.price, math);
  const X = (i) => pane.logicalToX(i);
  const Y = (v) => {
    const p = fromV(v, math);
    return p > 0 || pane.chartMath !== "log" ? layer.y(p) : null;
  };
  const add = (path, more = {}) => {
    if (path.length > 1 && path.every((q) => q.x != null && q.y != null)) lines.push({ path, ...more });
  };

  if (d.type === "timelines") {
    for (const l of levels) {
      const x = X(i0 + l.v);
      if (x == null) continue;
      add([{ x, y: 0 }, { x, y: size.height }], { color: l.c });
      if (s.labels) labels.push({ text: String(l.v), x: x + 3, y: size.height - 10, color: l.c });
    }
    return { lines, labels, box: null };
  }

  const i1 = pane.logicalOf(b.time),
    v1 = toV(b.price, math);
  const di = i1 - i0,
    dv = v1 - v0;
  // a point given as fractions of the box: r along time, u up in price
  const at = (r, u) => ({ time: pane.timeOfLogical(i0 + r * di), price: fromV(v0 + u * dv, math), x: X(i0 + r * di), y: Y(v0 + u * dv) });
  // from one such point to another; curves when the drawing's maths isn't the chart's
  const seg = (p, q, more, extend = "none") => {
    if (p.x == null || p.y == null || q.x == null || q.y == null) return;
    for (const path of layer.linePaths(d, p, q, size.width, extend)) add(path, more);
  };

  if (d.type === "gannfan") {
    const origin = at(0, 0);
    for (const l of levels) {
      const end = at(1, l.v);
      seg(origin, end, { color: l.c, strong: l.v === 1 }, "right");
      if (s.labels && end.x != null && end.y != null) labels.push({ text: ratioName(l.v), x: end.x + 3, y: end.y, color: l.c });
    }
    return { lines, labels, box: null };
  }

  const p00 = at(0, 0),
    p11 = at(1, 1);
  if (p00.x == null || p00.y == null || p11.x == null || p11.y == null) return { lines, labels, box: null };
  const box = { x: Math.min(p00.x, p11.x), y: Math.min(p00.y, p11.y), w: Math.abs(p11.x - p00.x), h: Math.abs(p11.y - p00.y) };
  const bottom = box.y + box.h;

  // the grid: each level is a price line and a time line
  for (const l of levels) {
    const left = at(0, l.v),
      right = at(1, l.v),
      up = at(l.v, 0),
      top = at(l.v, 1);
    const more = { color: l.c, faint: l.v !== 0 && l.v !== 1 };
    add([left, right], more);
    add([up, top], more);
    if (s.labels && up.x != null) labels.push({ text: String(+(l.v * Math.abs(di)).toFixed(0)), x: up.x, y: bottom + 9, align: "center", color: l.c });
    if (s.labels && d.type === "gannbox" && right.y != null) labels.push({ text: `${+l.v.toFixed(3)}  ${pane.formatPrice(right.price)}`, x: box.x + box.w + 4, y: right.y, color: l.c });
  }
  if (s.diag) {
    seg(at(0, 0), at(1, 1), { strong: true });
    seg(at(0, 1), at(1, 0), { strong: true });
  }
  // angle lines from every corner to the divisions on the two far sides
  if (s.corners) {
    for (const [r, u] of [[0, 0], [0, 1], [1, 0], [1, 1]])
      for (const l of levels) {
        if (l.v <= 0 || l.v >= 1) continue;
        seg(at(r, u), at(1 - r, l.v), { color: "#f23645", faint: true, dash: "dashed" });
        seg(at(r, u), at(l.v, 1 - u), { color: "#f23645", faint: true, dash: "dashed" });
      }
  }
  if (d.type === "gannsquare") {
    // the fan from the first corner: each ray stops where it leaves the square
    for (const k of [0.25, 0.5, 2, 4]) seg(at(0, 0), k > 1 ? at(1 / k, 1) : at(1, k), { color: "#089981" });
    // arcs: equal distance in candles and in (price per candle x candles) from the first corner
    if (s.arcs)
      for (const r of [0.25, 0.5, 0.75, 1]) {
        const path = [];
        for (let k = 0; k <= 48; k++) {
          const t = (k / 48) * (Math.PI / 2);
          const q = at(r * Math.cos(t), r * Math.sin(t));
          path.push({ x: q.x, y: q.y });
        }
        add(path, { color: "#ff9800", faint: true });
      }
  }
  return { lines, labels, box };
}

export function drawGann(ctx, layer, d, a, b, size, active) {
  const s = styleOf(d);
  const { lines, labels, box } = gannShapes(layer, d, a, b, size);
  if (box && s.fill) {
    ctx.fillStyle = s.fillColor;
    ctx.fillRect(box.x, box.y, box.w, box.h);
  }
  for (const l of lines) {
    ctx.strokeStyle = l.color || s.color;
    ctx.globalAlpha = l.faint ? 0.6 : 1;
    ctx.lineWidth = s.width + (l.strong ? 0.5 : 0) + (active ? 0.5 : 0) - (l.faint ? 0.5 : 0);
    ctx.setLineDash(dashOf(l.dash || s.dash, s.width));
    ctx.beginPath();
    l.path.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  ctx.textBaseline = "middle";
  let last = -1e9; // time labels that would run into each other are left out
  for (const t of labels) {
    if (t.align === "center") {
      if (Math.abs(t.x - last) < 22) continue;
      last = t.x;
    }
    ctx.textAlign = t.align || "left";
    ctx.fillStyle = t.color || s.color;
    ctx.fillText(t.text, t.x, t.y);
  }
  ctx.fillStyle = s.color;
  ctx.strokeStyle = s.color;
  ctx.lineWidth = s.width;
}
