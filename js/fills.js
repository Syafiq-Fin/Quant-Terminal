import { fillPolygons } from "../lib/band-fill.js";

// A shaded band between two indicator lines, like Pine's fill(plot1, plot2). Attached to the
// series of the first line, so it draws in that line's pane and on its price scale, under the lines.
export class FillBand {
  // `down`: the colour where the second line is on top (the Ichimoku cloud).
  constructor(pane, upper, lower, color, breaks, down) {
    this.down = down;
    this.pane = pane;
    this.upper = upper;
    this.lower = lower;
    this.color = color;
    this.breaks = breaks;
    this._view = {
      zOrder: () => "bottom",
      renderer: () => ({
        draw: (target) =>
          target.useMediaCoordinateSpace(({ context }) => this.draw(context)),
      }),
    };
  }

  // --- ISeriesPrimitive ---
  attached({ series, requestUpdate }) {
    this.series = series;
    requestUpdate();
  }
  detached() {
    this.series = null;
  }
  updateAllViews() {}
  paneViews() {
    return [this._view];
  }

  draw(ctx) {
    const s = this.series;
    const ts = this.pane.chart.timeScale();
    const range = ts.getVisibleLogicalRange();
    if (!s || !range) return;
    const from = Math.max(0, Math.floor(range.from) - 1);
    const to = Math.min(this.upper.length - 1, Math.ceil(range.to) + 1);
    if (this.down) {
      for (const shape of fillPolygons(this.upper.slice(from, to + 1), this.lower.slice(from, to + 1), this.color, this.down)) {
        const pts = [...shape.top, ...shape.bottom.reverse()].map(([i, v]) => {
          const x0 = ts.logicalToCoordinate(from + Math.floor(i)), x1 = ts.logicalToCoordinate(from + Math.ceil(i));
          return [x0 + (x1 - x0) * (i % 1), s.priceToCoordinate(v)];
        });
        ctx.beginPath();
        pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.fillStyle = shape.color;
        ctx.fill();
      }
      return;
    }
    ctx.fillStyle = this.color;
    // Fill each unbroken run of bars where both lines have a value.
    let run = [];
    const flush = () => {
      if (run.length > 1) {
        ctx.beginPath();
        run.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        for (let k = run.length - 1; k >= 0; k--) ctx.lineTo(run[k][0], run[k][2]);
        ctx.closePath();
        ctx.fill();
      }
      run = [];
    };
    for (let i = from; i <= to; i++) {
      if (this.breaks?.[i]) flush();
      const a = this.upper[i],
        b = this.lower[i];
      const x = ts.logicalToCoordinate(i);
      const ya = Number.isFinite(a) ? s.priceToCoordinate(a) : null;
      const yb = Number.isFinite(b) ? s.priceToCoordinate(b) : null;
      if (x == null || ya == null || yb == null) {
        flush();
        continue;
      }
      run.push([x, ya, yb]);
    }
    flush();
  }
}

// A tint behind the bars, like Pine's bgcolor(): one colour per bar (null for none), filling the
// whole height of the pane of the series it's attached to.
export class BackgroundTint {
  constructor(pane, colors) {
    this.pane = pane;
    this.colors = colors;
    this._view = {
      zOrder: () => "bottom",
      renderer: () => ({
        draw: (target) =>
          target.useMediaCoordinateSpace(({ context, mediaSize }) => this.draw(context, mediaSize.height)),
      }),
    };
  }

  // --- ISeriesPrimitive ---
  attached({ requestUpdate }) {
    requestUpdate();
  }
  detached() {}
  updateAllViews() {}
  paneViews() {
    return [this._view];
  }

  draw(ctx, height) {
    const ts = this.pane.chart.timeScale();
    const range = ts.getVisibleLogicalRange();
    if (!range) return;
    const from = Math.max(0, Math.floor(range.from) - 1);
    const to = Math.min(this.colors.length - 1, Math.ceil(range.to) + 1);
    const x0 = ts.logicalToCoordinate(from), x1 = ts.logicalToCoordinate(from + 1);
    if (to < from || x0 == null || x1 == null) return;
    const half = (x1 - x0) / 2;
    // One rectangle per run of bars with the same colour, so neighbouring bars meet without seams.
    let col = null, left = 0;
    for (let i = from; i <= to + 1; i++) {
      const c = i <= to && typeof this.colors[i] === "string" && this.colors[i] ? this.colors[i] : null;
      if (c === col) continue;
      const x = ts.logicalToCoordinate(i);
      if (x == null) return;
      if (col) {
        ctx.fillStyle = col;
        ctx.fillRect(left, 0, x - half - left, height);
      }
      col = c;
      left = x - half;
    }
  }
}

// Vertical lines through the whole height of the price chart, like Pine's line.new(extend.both)
// on one bar: [{ time, color, width, style }], times in UTC seconds, oldest first.
const DASHES = { dashed: (w) => [5 * w + 1, 4 * w], dotted: (w) => [w, 2 * w + 1] };
export class VerticalLines {
  constructor(pane, lines) {
    this.pane = pane;
    this.lines = lines;
    this._view = {
      zOrder: () => "bottom",
      renderer: () => ({
        draw: (target) =>
          target.useMediaCoordinateSpace(({ context, mediaSize }) => this.draw(context, mediaSize)),
      }),
    };
  }

  // --- ISeriesPrimitive ---
  attached({ requestUpdate }) {
    requestUpdate();
  }
  detached() {}
  updateAllViews() {}
  paneViews() {
    return [this._view];
  }

  draw(ctx, { width, height }) {
    ctx.save();
    for (const l of this.lines) {
      const x = this.pane.timeToX(l.time, l.ahead);
      const w = l.width || 1;
      if (x == null || x < -w || x > width + w) continue;
      ctx.strokeStyle = l.color || "#787b86";
      ctx.lineWidth = w;
      ctx.setLineDash(DASHES[l.style]?.(w) || []);
      // Odd widths sit on half pixels, so a 1 px line stays sharp.
      const px = Math.round(x) + (w % 2 ? 0.5 : 0);
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, height);
      ctx.stroke();
    }
    ctx.restore();
  }
}
