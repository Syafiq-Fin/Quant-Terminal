// Lines, boxes and labels an indicator draws on the price chart (Pine's line.new, box.new and
// label.new): { lines, boxes, labels }. x values are bar numbers (0 is the first bar, bars.length is
// one bar past the last, and fractions are fine), y values are prices. See docs/custom-indicators.md.

const DASH = { dashed: (w) => [5 * w, 4 * w], dotted: (w) => [w, 2 * w + 1] };
const FONT = { tiny: 9, small: 10.5, normal: 12, large: 15, huge: 20 };
const THEME = { text: "--text", muted: "--muted", bg: "--bg" };

export class IndicatorDrawings {
  constructor(pane, data) {
    this.pane = pane;
    this.data = data;
    const view = (zOrder, draw) => ({
      zOrder: () => zOrder,
      renderer: () => ({
        draw: (target) =>
          target.useMediaCoordinateSpace(({ context, mediaSize }) => {
            const at = this.scale(mediaSize.width);
            if (!at) return;
            context.save();
            draw.call(this, context, at, mediaSize);
            context.restore();
          }),
      }),
    });
    // Boxes sit behind the candles, lines over them, and text on top of everything.
    this._views = [view("bottom", this.drawBoxes), view("normal", this.drawLines), view("top", this.drawLabels)];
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
    return this._views;
  }

  // Bar number and price to pixels. The library only places whole bars, so the rest is worked out
  // from two of them.
  scale(width) {
    const ts = this.pane.chart.timeScale();
    const a = ts.logicalToCoordinate(0), b = ts.logicalToCoordinate(1000);
    if (!this.series || a == null || b == null) return null;
    const bar = (b - a) / 1000;
    const style = getComputedStyle(document.documentElement);
    return {
      bar,
      width,
      x: (i) => a + i * bar,
      y: (p) => this.series.priceToCoordinate(p),
      color: (c) => (THEME[c] ? style.getPropertyValue(THEME[c]).trim() : c),
    };
  }

  drawBoxes(ctx, at) {
    for (const b of this.data.boxes || []) {
      let x1 = at.x(Math.min(b.x1, b.x2)), x2 = at.x(Math.max(b.x1, b.x2));
      if (b.extend === "right" || b.extend === "both") x2 = Math.max(x2, at.width + 4);
      if (b.extend === "left" || b.extend === "both") x1 = Math.min(x1, -4);
      if (x2 < -4 || x1 > at.width + 4) continue;
      const ya = at.y(b.y1), yb = at.y(b.y2);
      if (ya == null || yb == null) continue;
      const top = Math.min(ya, yb), h = Math.max(1, Math.abs(ya - yb)), w = Math.max(1, x2 - x1);
      if (b.color) {
        ctx.fillStyle = at.color(b.color);
        ctx.fillRect(x1, top, w, h);
      }
      if (b.border) {
        const lw = b.borderWidth || 1;
        ctx.strokeStyle = at.color(b.border);
        ctx.lineWidth = lw;
        ctx.setLineDash(DASH[b.borderStyle]?.(lw) || []);
        ctx.strokeRect(x1, top, w, h);
        ctx.setLineDash([]);
      }
      if (b.text) {
        ctx.font = `${FONT[b.size] || FONT.tiny}px ${this.fontFamily()}`;
        ctx.fillStyle = at.color(b.textColor || "text");
        ctx.textBaseline = "middle";
        ctx.textAlign = b.align || "right";
        const tx = b.align === "left" ? x1 + 3 : b.align === "center" ? (x1 + x2) / 2 : Math.min(x2, at.width) - 3;
        ctx.fillText(b.text, tx, top + h / 2);
      }
    }
  }

  drawLines(ctx, at) {
    for (const l of this.data.lines || []) {
      let x1 = at.x(l.x1), x2 = at.x(l.x2), y1 = at.y(l.y1), y2 = at.y(l.y2);
      if (y1 == null || y2 == null) continue;
      if (l.extend && x1 !== x2) {
        if (x1 > x2) [x1, y1, x2, y2] = [x2, y2, x1, y1];
        const m = (y2 - y1) / (x2 - x1);
        if (l.extend !== "left" && x2 < at.width + 4) [x2, y2] = [at.width + 4, y2 + m * (at.width + 4 - x2)];
        if (l.extend !== "right" && x1 > -4) [x1, y1] = [-4, y1 + m * (-4 - x1)];
      }
      const w = l.width || 1;
      if (Math.max(x1, x2) < -w || Math.min(x1, x2) > at.width + w) continue;
      ctx.strokeStyle = at.color(l.color || "muted");
      ctx.lineWidth = w;
      ctx.setLineDash(DASH[l.style]?.(w) || []);
      // Straight lines with an odd width sit on half pixels, so they stay sharp.
      const half = w % 2 ? 0.5 : 0;
      if (y1 === y2) y1 = y2 = Math.round(y1) + half;
      if (x1 === x2) x1 = x2 = Math.round(x1) + half;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  }

  drawLabels(ctx, at, { height }) {
    const bars = this.pane.shown;
    ctx.textBaseline = "middle";
    for (const l of this.data.labels || []) {
      const x = at.x(l.x);
      if (x < -200 || x > at.width + 200) continue;
      // A label with no price hangs off its bar, above the high or below the low.
      const bar = bars[Math.round(l.x)];
      const below = l.position === "below";
      const price = Number.isFinite(l.y) ? l.y : bar && (below ? bar.low : bar.high);
      const y = price == null ? null : at.y(price);
      if (y == null || y < -60 || y > height + 60) continue;
      const font = FONT[l.size] || FONT.small;
      if (l.shape === "circle" || l.shape === "square") {
        const r = Math.max(2, Math.min(font * 0.42, at.bar * 0.9 + 1));
        const cy = l.position === "above" ? y - r - 3 : below ? y + r + 3 : y;
        ctx.fillStyle = at.color(l.bg || l.color || "muted");
        ctx.beginPath();
        if (l.shape === "circle") ctx.arc(x, cy, r, 0, 7);
        else ctx.rect(x - r, cy - r, 2 * r, 2 * r);
        ctx.fill();
        continue;
      }
      const rows = String(l.text ?? "").split("\n");
      if (!l.text) continue;
      ctx.font = `${l.bold ? "600 " : ""}${font}px ${this.fontFamily()}`;
      const lh = font * 1.25, pad = l.bg ? 4 : 2, gap = l.bg ? 5 : 2;
      const w = Math.max(...rows.map((r) => ctx.measureText(r).width)) + 2 * pad;
      const h = rows.length * lh + (l.bg ? 3 : 0);
      const pos = l.position || "center";
      const left = pos === "right" ? x + gap : pos === "left" ? x - gap - w : x - w / 2;
      const top = pos === "above" ? y - gap - h : below ? y + gap : y - h / 2;
      if (l.bg) {
        ctx.fillStyle = at.color(l.bg);
        ctx.beginPath();
        ctx.roundRect(left, top, w, h, 3);
        // the little pointer towards the price
        if (pos === "above") ctx.moveTo(x - 4, top + h), ctx.lineTo(x, y - 1), ctx.lineTo(x + 4, top + h);
        if (below) ctx.moveTo(x - 4, top), ctx.lineTo(x, y + 1), ctx.lineTo(x + 4, top);
        ctx.fill();
      }
      ctx.fillStyle = at.color(l.color || "text");
      ctx.textAlign = l.align || "center";
      const tx = l.align === "left" ? left + pad : l.align === "right" ? left + w - pad : left + w / 2;
      rows.forEach((r, k) => ctx.fillText(r, tx, top + (h - rows.length * lh) / 2 + lh * (k + 0.5)));
    }
  }

  fontFamily() {
    const look = document.documentElement.dataset.look || "";
    if (this._fontLook !== look) {
      this._fontLook = look;
      this._font = getComputedStyle(document.documentElement).getPropertyValue("--font-ui").trim() || "sans-serif";
    }
    return this._font;
  }
}

// How many bars past the last one the drawings reach, so the chart can leave room for them.
export function barsAhead(d, n) {
  let far = 0;
  for (const l of d?.lines || []) far = Math.max(far, l.x1, l.x2);
  for (const b of d?.boxes || []) far = Math.max(far, b.x1, b.x2);
  for (const l of d?.labels || []) far = Math.max(far, l.x);
  return Math.max(0, Math.ceil(far - (n - 1)));
}
