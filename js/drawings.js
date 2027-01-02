// Drawing tools, rendered as a Lightweight Charts series primitive. Points are stored as
// { time (UTC seconds), price } so drawings stay put when you change timeframe.

import { styleOf, dashOf, visibleOn, levelsOf, GANN } from "../lib/draw-style.js";
import { gannShapes, drawGann } from "./gann.js";
import { toV, fromV, priceAt, fibPrice, mathFor, perCandle } from "../lib/draw-math.js";

export const TOOLS = [
  { id: "cursor", label: "Cursor", icon: '<path d="M5 3l14 7-6 2-2 6z"/>' },
  {
    id: "trend",
    label: "Trend line",
    points: 2,
    icon: '<path d="M4 19L20 5"/><circle cx="4" cy="19" r="1.6"/><circle cx="20" cy="5" r="1.6"/>',
  },
  {
    id: "ray",
    label: "Ray",
    points: 2,
    icon: '<path d="M4 19L21 4"/><circle cx="4" cy="19" r="1.6"/><circle cx="11" cy="13" r="1.6"/>',
  },
  {
    id: "extended",
    label: "Extended line",
    points: 2,
    icon: '<path d="M2 21L22 3"/><circle cx="8" cy="16" r="1.6"/><circle cx="16" cy="9" r="1.6"/>',
  },
  {
    id: "hline",
    label: "Horizontal line",
    points: 1,
    icon: '<path d="M3 12h18"/><circle cx="12" cy="12" r="1.6"/>',
  },
  {
    id: "hray",
    label: "Horizontal ray",
    points: 1,
    icon: '<path d="M8 12h13"/><circle cx="8" cy="12" r="1.6"/>',
  },
  {
    id: "vline",
    label: "Vertical line",
    points: 1,
    icon: '<path d="M12 3v18"/><circle cx="12" cy="12" r="1.6"/>',
  },
  {
    id: "channel",
    label: "Parallel channel",
    points: 3,
    icon: '<path d="M3 15L15 5M9 21l12-10"/>',
  },
  {
    id: "rect",
    label: "Rectangle",
    points: 2,
    icon: '<rect x="4" y="6" width="16" height="12" rx="1"/>',
  },
  {
    id: "fib",
    label: "Fib retracement",
    points: 2,
    icon: '<path d="M3 5h18M3 10h18M3 14h18M3 19h18" stroke-dasharray="2 2"/>',
  },
  {
    id: "gannfan",
    label: "Gann fan",
    points: 2,
    icon: '<path d="M4 20L20 4M4 20L20 12M4 20L12 4"/><circle cx="4" cy="20" r="1.6"/>',
  },
  {
    id: "gannbox",
    label: "Gann box",
    points: 2,
    icon: '<rect x="4" y="4" width="16" height="16"/><path d="M4 12h16M12 4v16M4 20L20 4"/>',
  },
  {
    id: "gannsquare",
    label: "Gann square",
    points: 2,
    icon: '<rect x="4" y="4" width="16" height="16"/><path d="M4 20L20 4M4 8a12 12 0 0 1 12 12"/>',
  },
  {
    id: "timelines",
    label: "Gann time lines",
    points: 1,
    icon: '<path d="M4 4v16M8 4v16M14 4v16M21 4v16"/>',
  },
  {
    id: "measure",
    label: "Price range / measure",
    points: 2,
    icon: '<path d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4"/>',
  },
  {
    id: "long",
    label: "Long position",
    points: 2,
    icon: '<rect x="4" y="5" width="16" height="7" fill="currentColor" fill-opacity=".25"/><rect x="4" y="12" width="16" height="7"/>',
  },
  {
    id: "short",
    label: "Short position",
    points: 2,
    icon: '<rect x="4" y="5" width="16" height="7"/><rect x="4" y="12" width="16" height="7" fill="currentColor" fill-opacity=".25"/>',
  },
  {
    id: "text",
    label: "Text note",
    points: 1,
    icon: '<path d="M5 6h14M12 6v13"/>',
  },
];
export const TOOL_BY_ID = Object.fromEntries(TOOLS.map((t) => [t.id, t]));

// Shift: the end point `b` locked to the nearest 45° step from `a` (pixels). axis says when the
// result is flat ("h") or upright ("v"), so callers can copy the anchor's price or time exactly.
export function constrain45(a, b) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    r = Math.hypot(dx, dy);
  if (!r) return { x: b.x, y: b.y, axis: null };
  const k = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
  const ang = (k * Math.PI) / 4;
  return {
    x: a.x + r * Math.cos(ang),
    y: a.y + r * Math.sin(ang),
    axis: k % 4 === 0 ? "h" : k % 4 === 2 ? "v" : null,
  };
}

// Ctrl (Cmd on Mac): the bar's open, high, low or close nearest to `price`.
export function snapToOHLC(bar, price) {
  return [bar.open, bar.high, bar.low, bar.close].reduce((best, v) =>
    Math.abs(v - price) < Math.abs(best - price) ? v : best,
  );
}

const COLORS = {
  line: "#2962ff",
  fib: "#787b86",
  up: "rgba(8,153,129,",
  down: "rgba(242,54,69,",
};

export class DrawingLayer {
  constructor(pane) {
    this.pane = pane;
    this.items = [];
    this.temp = null;
    this.selected = null;
    this._view = {
      zOrder: () => "top",
      renderer: () => ({
        draw: (target) =>
          target.useMediaCoordinateSpace(({ context, mediaSize }) =>
            this.draw(context, mediaSize),
          ),
      }),
    };
  }

  // --- ISeriesPrimitive ---
  attached({ series, requestUpdate }) {
    this.series = series;
    this.requestUpdate = requestUpdate;
  }
  detached() {
    this.series = null;
  }
  updateAllViews() {}
  paneViews() {
    return [this._view];
  }
  update() {
    this.pane.syncSel?.();
    this.requestUpdate?.();
  }

  x(t) {
    return this.pane.timeToX(t);
  }
  y(p) {
    return this.series?.priceToCoordinate(p) ?? null;
  }

  // The pixel paths of the line through drawing points a and b. `extend`: "none", "right" (past b)
  // or "both". When the line's maths is the chart's scale it is straight on screen; otherwise it
  // is worked out price by price and curves. `shift` (in v units) makes a channel's second side.
  linePaths(d, a, b, width, extend = "none", shift = 0) {
    const math = mathFor(d, this.pane.chartMath);
    const dx = b.x - a.x;
    if (math === this.pane.chartMath || Math.abs(dx) < 0.5) {
      const move = (q) => {
        if (!shift) return q;
        const y = this.y(fromV(toV(q.price, math) + shift, math));
        return y == null ? q : { x: q.x, y };
      };
      let p = move(a),
        q = move(b);
      const run = Math.hypot(q.x - p.x, q.y - p.y);
      if (extend !== "none" && run) {
        const ux = ((q.x - p.x) / run) * 1e5,
          uy = ((q.y - p.y) / run) * 1e5;
        if (extend !== "right") p = { x: p.x - ux, y: p.y - uy };
        if (extend !== "left") q = { x: q.x + ux, y: q.y + uy };
      }
      return [[p, q]];
    }
    const i1 = this.pane.logicalOf(a.time),
      i2 = this.pane.logicalOf(b.time);
    let x0 = a.x,
      x1 = b.x;
    if (extend === "right" || extend === "both") x1 = dx > 0 ? Math.max(b.x, width) : Math.min(b.x, 0);
    if (extend === "left" || extend === "both") x0 = dx > 0 ? Math.min(a.x, 0) : Math.max(a.x, width);
    const steps = Math.min(600, Math.max(1, Math.ceil(Math.abs(x1 - x0) / 4)));
    const paths = [[]];
    for (let k = 0; k <= steps; k++) {
      const x = x0 + ((x1 - x0) * k) / steps;
      let price = priceAt(i1, a.price, i2, b.price, i1 + ((x - a.x) / dx) * (i2 - i1), math);
      if (shift) price = fromV(toV(price, math) + shift, math);
      // arithmetic lines can reach zero or below, which a log chart can't show
      const y = price > 0 || this.pane.chartMath !== "log" ? this.y(price) : null;
      if (y == null) paths.push([]);
      else paths.at(-1).push({ x, y });
    }
    return paths.filter((p) => p.length > 1);
  }

  // How far a channel's third point sits from its first side, in the line's own maths.
  channelShift(d, a, b, c) {
    const math = mathFor(d, this.pane.chartMath);
    const at = priceAt(this.pane.logicalOf(a.time), a.price, this.pane.logicalOf(b.time), b.price, this.pane.logicalOf(c.time), math);
    const shift = toV(c.price, math) - toV(at, math);
    return Number.isFinite(shift) ? shift : 0;
  }

  setItems(items) {
    this.items = items || [];
    this.selected = null;
    this.update();
  }

  draw(ctx, size) {
    if (!this.pane.drawReady) return;
    ctx.save();
    ctx.font = "11px -apple-system, Segoe UI, Roboto, sans-serif";
    for (const d of [...this.items, ...(this.temp ? [this.temp] : [])]) {
      if (d !== this.temp && !visibleOn(d, this.pane.cfg.tf)) continue;
      try {
        this.drawOne(ctx, size, d, d === this.selected || d === this.temp);
      } catch {
        /* off-screen */
      }
    }
    if (this.pane.aim) this.drawAim(ctx, size);
    ctx.restore();
  }

  // The aiming crosshair, and the spot the point will really go to (the magnet may move it).
  drawAim(ctx, size) {
    const { x, y } = this.pane.aim;
    ctx.strokeStyle = COLORS.line;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size.width, y);
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size.height);
    ctx.stroke();
    ctx.setLineDash([]);
    const pane = this.pane;
    const pt = pane.adjustPoint(pane.pointAt({ point: { x, y }, logical: 0 }), null, {});
    if (!pt) return;
    const px = this.x(pt.time),
      py = this.y(pt.price);
    ctx.beginPath();
    ctx.arc(px, py, 7, 0, Math.PI * 2);
    ctx.stroke();
    const text = pane.formatPrice(pt.price);
    const w = ctx.measureText(text).width + 10;
    const left = px + 12 + w > size.width ? px - 12 - w : px + 12;
    ctx.fillStyle = COLORS.line;
    ctx.fillRect(left, py - 24, w, 16);
    ctx.fillStyle = "#fff";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(text, left + 5, py - 16);
  }

  drawOne(ctx, size, d, active) {
    const pts = d.points.map((p) => ({
      x: this.x(p.time),
      y: this.y(p.price),
      ...p,
    }));
    if (pts.some((p) => p.x == null || p.y == null)) return;
    const s = styleOf(d);
    const color = s.color;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = s.width + (active ? 0.5 : 0);
    ctx.setLineDash(dashOf(s.dash, s.width));
    const [a, b, c] = pts;
    const line = (x1, y1, x2, y2) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    };
    const label = (txt, x, y, align = "left", bg = null) => {
      ctx.textAlign = align;
      ctx.textBaseline = "middle";
      if (bg) {
        const w = ctx.measureText(txt).width + 10;
        ctx.fillStyle = bg;
        ctx.fillRect(
          align === "center" ? x - w / 2 : align === "right" ? x - w : x,
          y - 9,
          w,
          18,
        );
        ctx.fillStyle = "#fff";
        ctx.fillText(
          txt,
          align === "center" ? x : align === "right" ? x - 5 : x + 5,
          y,
        );
        ctx.fillStyle = color;
      } else ctx.fillText(txt, x, y);
    };
    const extend = (p, q, both) => {
      const dx = q.x - p.x,
        dy = q.y - p.y;
      if (dx === 0 && dy === 0) return [p, q];
      const far = 1e5;
      const len = Math.hypot(dx, dy);
      const e2 = { x: p.x + (dx / len) * far, y: p.y + (dy / len) * far };
      const e1 = both
        ? { x: p.x - (dx / len) * far, y: p.y - (dy / len) * far }
        : p;
      return [e1, e2];
    };
    const price = (v) => this.pane.formatPrice(v);
    const stroke = (paths) => {
      for (const path of paths) {
        ctx.beginPath();
        path.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.stroke();
      }
    };

    // a rectangle or Fib's left and right edges, after extending
    const span = () => {
      let x1 = Math.min(a.x, b.x),
        x2 = Math.max(a.x, b.x);
      if (s.extend === "left" || s.extend === "both") x1 = Math.min(x1, 0);
      if (s.extend === "right" || s.extend === "both") x2 = Math.max(x2, size.width);
      return [x1, x2];
    };
    const midStyle = () => {
      ctx.strokeStyle = s.midColor;
      ctx.lineWidth = 1;
      ctx.setLineDash(dashOf(s.midDash, 1));
    };

    if (GANN.includes(d.type)) drawGann(ctx, this, d, a, b, size, active);
    else switch (d.type) {
      case "trend":
      case "ray":
      case "extended":
        stroke(this.linePaths(d, a, b, size.width, s.extend));
        break;
      case "hline":
      case "hray":
        line(d.type === "hline" ? 0 : a.x, a.y, size.width, a.y);
        label(price(a.price), size.width - 4, a.y - 10, "right");
        break;
      case "vline":
        line(a.x, 0, a.x, size.height);
        break;
      case "channel": {
        const base = this.linePaths(d, a, b, size.width, s.extend);
        const shift = c ? this.channelShift(d, a, b, c) : 0;
        const side = c ? this.linePaths(d, a, b, size.width, s.extend, shift) : [];
        if (c && s.fill) {
          ctx.fillStyle = s.fillColor;
          ctx.beginPath();
          [...base.flat(), ...side.flat().reverse()].forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = color;
        }
        stroke(base);
        stroke(side);
        if (c && s.mid) {
          midStyle();
          stroke(this.linePaths(d, a, b, size.width, s.extend, shift / 2));
        }
        break;
      }
      case "rect": {
        const [x1, x2] = span(),
          top = Math.min(a.y, b.y),
          h = Math.abs(b.y - a.y);
        if (s.fill) {
          ctx.fillStyle = s.fillColor;
          ctx.fillRect(x1, top, x2 - x1, h);
          ctx.fillStyle = color;
        }
        ctx.strokeRect(x1, top, x2 - x1, h);
        if (s.mid) {
          // halfway in price, which on a log chart isn't halfway up the box
          const y = this.y((a.price + b.price) / 2);
          midStyle();
          if (y != null) line(x1, y, x2, y);
        }
        break;
      }
      case "fib": {
        const [x1, x2] = span();
        for (const level of levelsOf(d)) {
          const lv = level.v;
          if (level.on === false || !Number.isFinite(lv)) continue;
          const p = fibPrice(a.price, b.price, lv, mathFor(d, this.pane.chartMath));
          const y = this.y(p);
          if (y == null) continue;
          ctx.globalAlpha = lv === 0.5 || lv === 0.618 ? 1 : 0.7;
          ctx.strokeStyle = ctx.fillStyle = level.c || color;
          line(x1, y, x2, y);
          ctx.globalAlpha = 1;
          label(`${lv} (${price(p)})`, Math.max(x1, 0) + 2, y - 8);
        }
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = ctx.fillStyle = color;
        stroke(this.linePaths(d, a, b, size.width));
        break;
      }
      case "measure": {
        ctx.setLineDash([]);
        const up = b.price >= a.price;
        ctx.fillStyle = (up ? COLORS.up : COLORS.down) + "0.15)";
        ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
        ctx.strokeStyle = (up ? COLORS.up : COLORS.down) + "1)";
        line((a.x + b.x) / 2, a.y, (a.x + b.x) / 2, b.y);
        const bars = Math.round(
          this.pane.logicalOf(b.time) - this.pane.logicalOf(a.time),
        );
        const diff = b.price - a.price,
          pct = (diff / a.price) * 100,
          each = perCandle(a.price, b.price, bars);
        ctx.fillStyle = (up ? COLORS.up : COLORS.down) + "1)";
        label(
          `${diff >= 0 ? "+" : ""}${price(diff)} (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%)  ${bars} bars${each == null ? "" : `  ${each >= 0 ? "+" : ""}${each.toFixed(2)}%/bar`}`,
          (a.x + b.x) / 2,
          b.y + (up ? -14 : 14),
          "center",
          (up ? COLORS.up : COLORS.down) + "0.9)",
        );
        break;
      }
      case "long":
      case "short": {
        ctx.setLineDash([]);
        // first point = entry, second point sets the stop (its price) and the width (its time); target = 2R
        const dir = d.type === "long" ? 1 : -1;
        const risk = Math.abs(a.price - b.price) || a.price * 0.01;
        const stop = a.price - dir * risk,
          target = a.price + dir * risk * (d.rr || 2);
        const ys = this.y(stop),
          yt = this.y(target);
        const x1 = Math.min(a.x, b.x),
          w = Math.max(Math.abs(b.x - a.x), 40);
        ctx.fillStyle = COLORS.up + "0.18)";
        ctx.fillRect(x1, a.y, w, yt - a.y);
        ctx.fillStyle = COLORS.down + "0.18)";
        ctx.fillRect(x1, a.y, w, ys - a.y);
        ctx.strokeStyle = "#787b86";
        line(x1, a.y, x1 + w, a.y);
        ctx.fillStyle = COLORS.up + "1)";
        label(
          `Target ${price(target)} (${(((target - a.price) / a.price) * 100 * dir).toFixed(2)}%)`,
          x1 + w / 2,
          yt + (dir > 0 ? 10 : -10),
          "center",
          COLORS.up + "0.9)",
        );
        label(
          `Stop ${price(stop)} (${(((a.price - stop) / a.price) * 100 * dir).toFixed(2)}%)`,
          x1 + w / 2,
          ys + (dir > 0 ? -10 : 10),
          "center",
          COLORS.down + "0.9)",
        );
        ctx.fillStyle = "#787b86";
        label(
          `Entry ${price(a.price)}  R:R ${(d.rr || 2).toFixed(1)}`,
          x1 + 4,
          a.y - 9,
        );
        break;
      }
      case "text": {
        const lines = String(d.text || "Note").split("\n");
        ctx.font = this.font(s);
        const w = Math.max(...lines.map((t) => ctx.measureText(t).width)) + 10,
          h = lines.length * (s.textSize + 4) + 4;
        ctx.fillRect(a.x, a.y - h / 2, w, h);
        ctx.fillStyle = s.textColor;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        lines.forEach((t, i) => ctx.fillText(t, a.x + 5, a.y - h / 2 + 2 + (i + 0.5) * (s.textSize + 4)));
        break;
      }
      default:
        break;
    }
    if (d.text && d.type !== "text") this.drawText(ctx, size, d, s, pts);
    ctx.setLineDash([]);
    if (active && !d.locked) {
      const radius = matchMedia("(pointer: coarse)").matches ? 7 : 4;
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      for (const p of pts) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  font(s) {
    return `${s.italic ? "italic " : ""}${s.bold ? "700 " : ""}${s.textSize}px -apple-system, Segoe UI, Roboto, sans-serif`;
  }

  // The label typed on a line or box, placed by its top/inside/bottom and left/center/right setting.
  drawText(ctx, size, d, s, pts) {
    const [a, b = a] = pts;
    const [l, r] = a.x <= b.x ? [a, b] : [b, a];
    let x = s.alignH === "left" ? l.x : s.alignH === "right" ? r.x : (l.x + r.x) / 2;
    // on a line the words sit on the line itself, on a box at its edges
    let y = s.alignH === "left" ? l.y : s.alignH === "right" ? r.y : (l.y + r.y) / 2;
    let top = y,
      bottom = y;
    if (d.type === "rect" || d.type === "fib") {
      top = Math.min(a.y, b.y);
      bottom = Math.max(a.y, b.y);
      y = (top + bottom) / 2;
      // an extended box has its edges at the sides of the chart
      if (s.alignH === "left" && (s.extend === "left" || s.extend === "both")) x = 4;
      if (s.alignH === "right" && (s.extend === "right" || s.extend === "both")) x = size.width - 4;
    } else if (d.type === "hline" || d.type === "hray") {
      const from = d.type === "hline" ? 0 : a.x;
      x = s.alignH === "left" ? from + 4 : s.alignH === "right" ? size.width - 70 : (from + size.width) / 2;
    } else if (d.type === "vline") {
      x = a.x;
      top = bottom = y = s.alignV === "top" ? 60 : s.alignV === "bottom" ? size.height - 30 : size.height / 2;
    }
    const lines = String(d.text).split("\n"),
      step = s.textSize + 4;
    let at = y - ((lines.length - 1) * step) / 2;
    if (s.alignV === "top") at = top - 4 - (lines.length - 0.5) * step;
    if (s.alignV === "bottom") at = bottom + 4 + step / 2;
    ctx.font = this.font(s);
    ctx.fillStyle = s.textColor;
    ctx.textAlign = s.alignH;
    ctx.textBaseline = "middle";
    lines.forEach((t, i) => ctx.fillText(t, x, at + i * step));
  }

  // Index of the drawing's point under (x, y), or -1, for resizing by its handles.
  handleAt(d, x, y, near = 7) {
    return d.points.findIndex(
      (p) => Math.hypot(this.x(p.time) - x, this.y(p.price) - y) <= near,
    );
  }

  // Nearest drawing within a few pixels of (x, y), for selecting.
  hitTest(x, y, near = 7) {
    let best = null,
      bestD = near;
    const segDist = (p, q) => {
      const dx = q.x - p.x,
        dy = q.y - p.y,
        l2 = dx * dx + dy * dy;
      const t = l2
        ? Math.max(0, Math.min(1, ((x - p.x) * dx + (y - p.y) * dy) / l2))
        : 0;
      return Math.hypot(x - (p.x + t * dx), y - (p.y + t * dy));
    };
    for (const d of this.items) {
      if (!visibleOn(d, this.pane.cfg.tf)) continue;
      const s = styleOf(d);
      const pts = d.points.map((p) => ({
        x: this.x(p.time),
        y: this.y(p.price),
      }));
      if (pts.some((p) => p.x == null || p.y == null)) continue;
      const [a, b] = pts;
      let dist = Infinity;
      if (GANN.includes(d.type)) {
        const size = { width: this.pane.chart.timeScale().width(), height: this.pane.chart.panes()[0].getHeight() };
        const [fa, fb] = d.points.map((p, i) => ({ ...p, ...pts[i] }));
        for (const { path } of gannShapes(this, d, fa, fb, size).lines)
          for (let i = 1; i < path.length; i++) dist = Math.min(dist, segDist(path[i - 1], path[i]));
      } else if (d.type === "hline") dist = Math.abs(y - a.y);
      else if (d.type === "hray")
        dist = x >= a.x - 4 ? Math.abs(y - a.y) : Infinity;
      else if (d.type === "vline") dist = Math.abs(x - a.x);
      else if (d.type === "text")
        dist =
          x >= a.x - 4 && x <= a.x + 120 && Math.abs(y - a.y) < 12
            ? 0
            : Infinity;
      else if (["rect", "fib", "measure", "long", "short"].includes(d.type)) {
        const left = s.extend === "left" || s.extend === "both",
          right = s.extend === "right" || s.extend === "both";
        const inside =
          (left || x >= Math.min(a.x, b.x) - 4) &&
          (right || x <= Math.max(a.x, b.x, a.x + 40) + 4) &&
          y >= Math.min(a.y, b.y) - 40 &&
          y <= Math.max(a.y, b.y) + 40;
        dist = inside ? 3 : Infinity;
      } else if (b) {
        const w = this.pane.chart.timeScale().width();
        const full = d.points.map((p, i) => ({ ...p, ...pts[i] }));
        const [fa, fb, fc] = full;
        let paths = this.linePaths(d, fa, fb, w, s.extend);
        if (d.type === "channel" && fc) paths = [...paths, ...this.linePaths(d, fa, fb, w, s.extend, this.channelShift(d, fa, fb, fc))];
        for (const path of paths)
          for (let i = 1; i < path.length; i++) dist = Math.min(dist, segDist(path[i - 1], path[i]));
      }
      if (dist < bestD) {
        bestD = dist;
        best = d;
      }
    }
    return best;
  }
}
