// One chart: candles + volume + any number of indicators, drawings, compare symbols, replay and live data.
import { api, fmtPrice, fmtPct, esc, ticker, exchange } from "./api.js";
import { BY_ID, compute, periodKey, levelList, framesOf, symbolsOf, wantsCompany } from "../lib/indicators.js";
import {
  parseTf,
  isIntraday,
  heikinAshi,
  renko,
  lineBreak,
  rangeBars,
  kagi,
  pointFigure,
  barClose,
  finishedBars,
} from "../lib/series.js";
import { logicalIn } from "../lib/draw-math.js";
import { setAim, aimTouch, pressDrag, buildPaneExtras, watchDoubleTap } from "./placing.js";
import { syncToolbar, openSettings, defaultsFor } from "./draw-menu.js";
import { DrawingLayer, TOOL_BY_ID, constrain45, snapToOHLC } from "./drawings.js";
import { VolumeProfile, SessionVolumeProfile, RangeVolumeProfile } from "./volume-profile.js";
import { withFutures } from "../lib/futures.js";
import { chartLook } from "../lib/look.js";
import { nextSessionEvent, fmtWait } from "../lib/sessions.js";
import { FillBand, BackgroundTint, VerticalLines } from "./fills.js";
import { IndicatorDrawings, barsAhead } from "./ind-drawings.js";
import { viewRange } from "../lib/view.js";

const LW = window.LightweightCharts;

// Quick date ranges: [label, seconds of history, timeframe to switch to when the current one
// would show too few bars (under 20) or more than are loaded].
const RANGES = [
  ["1D", 86400, "5m"],
  ["7D", 7 * 86400, "30m"],
  ["1M", 30 * 86400, "2h"],
  ["3M", 91 * 86400, "4h"],
  ["6M", 182 * 86400, "1D"],
  ["YTD", null, "1D"],
  ["1Y", 365 * 86400, "1D"],
  ["5Y", 5 * 365 * 86400, "1W"],
  ["All", Infinity, null],
];
// Chart types whose last bar is a real time bucket, so a countdown to its close makes sense.
const TIME_TYPES = ["candles", "hollow", "bars", "heikin", "line", "linemarkers", "step", "area", "baseline", "columns"];
// Markets that trade around the clock, so daily and longer bars close on the clock too.
const ALL_DAY = ["BINANCE", "COINBASE", "KRAKEN", "BYBIT", "BLOFIN", "OKX", "BITGET", "GATE", "MEXC", "KUCOIN"];
const two = (v) => String(v).padStart(2, "0");
function fmtClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400),
    h = Math.floor((s % 86400) / 3600),
    m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${two(h)}h`;
  return h ? `${two(h)}:${two(m)}:${two(s % 60)}` : `${two(m)}:${two(s % 60)}`;
}

export const CHART_TYPES = [
  ["candles", "Candles"],
  ["hollow", "Hollow candles"],
  ["bars", "Bars"],
  ["heikin", "Heikin Ashi"],
  ["line", "Line"],
  ["linemarkers", "Line with markers"],
  ["step", "Step line"],
  ["area", "Area"],
  ["baseline", "Baseline"],
  ["columns", "Columns"],
  ["renko", "Renko"],
  ["linebreak", "Line break"],
  ["range", "Range bars"],
  ["kagi", "Kagi"],
  ["pnf", "Point & figure"],
];
// Chart types built from price alone, with no meaningful volume per bar.
const PRICE_ONLY = ["renko", "linebreak", "kagi", "pnf"];
const BINANCE_WS_TF = {
  "1s": "1s",
  "1m": "1m",
  "3m": "3m",
  "5m": "5m",
  "15m": "15m",
  "30m": "30m",
  "1h": "1h",
  "2h": "2h",
  "4h": "4h",
  "6h": "6h",
  "8h": "8h",
  "12h": "12h",
  "1D": "1d",
  "3D": "3d",
  "1W": "1w",
  "1M": "1M",
};
const ICON = {
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};
const css = (name) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();
let uidSeq = 0;
export const newUid = () =>
  `i${Date.now().toString(36)}${(uidSeq++).toString(36)}`;

// A chart line can't skip a blank point: it joins the neighbours. A segment takes the colour of
// the point it starts from, so hiding a gap means making the point before it transparent and
// parking the gap's points (invisibly) at the next real value.
const CLEAR = "rgba(0,0,0,0)";
// `colors` (optional): one colour per bar, like Pine's plot(color = series).
function lineData(vals, breaks, timeAt, n, colors) {
  const out = [];
  const next = new Array(vals.length);
  let nv = NaN;
  for (let i = vals.length - 1; i >= 0; i--) { if (Number.isFinite(vals[i])) nv = vals[i]; next[i] = nv; }
  let started = false;
  for (let i = 0; i < vals.length; i++) {
    const v = vals[i], time = timeAt(i);
    if (!Number.isFinite(v)) {
      if (i >= n) continue;
      out.push(started && Number.isFinite(next[i]) ? { time, value: next[i], color: CLEAR } : { time });
      continue;
    }
    started = true;
    const gapAhead = i + 1 < vals.length && (!Number.isFinite(vals[i + 1]) || breaks?.[i + 1]);
    const c = colors?.[i];
    out.push(gapAhead ? { time, value: v, color: CLEAR } : c ? { time, value: v, color: c } : { time, value: v });
  }
  return out;
}
function histData(vals, colors, timeAt, n) {
  const out = [];
  for (let i = 0; i < vals.length; i++) {
    const v = vals[i];
    if (i >= n && !Number.isFinite(v)) continue;
    if (!Number.isFinite(v)) out.push({ time: timeAt(i) });
    else out.push(colors ? { time: timeAt(i), value: v, color: colors[i] } : { time: timeAt(i), value: v });
  }
  return out;
}
// Give a series new points, touching only what changed. A live tick usually moves just the last
// point (or adds one), which update() does cheaply; a change further back needs the full setData.
function applyData(series, data) {
  const old = series.qtData;
  series.qtData = data;
  if (!old) return series.setData(data);
  const same = (a, b) => a.time === b.time && a.value === b.value && a.color === b.color;
  const m = Math.min(old.length, data.length);
  let i = 0;
  while (i < m && same(old[i], data[i])) i++;
  if (i === m && old.length === data.length) return; // nothing moved
  // Only the tail differs: the old last point (still the series' last) and any new ones after it.
  if (data.length >= old.length && i >= old.length - 1 && data.length - i <= 3) {
    try {
      for (let k = i; k < data.length; k++) series.update(data[k]);
      return;
    } catch { /* a point earlier than the series' last: fall back to the full list */ }
  }
  series.setData(data);
}

// Higher-timeframe values onto chart bars. A chart bar sees a higher-timeframe bar only once that
// bar has finished, except inside the newest one, where it shows the still-forming value (as
// TradingView does in real time).
// Drawings made on higher-timeframe bars: the same moments, as bar numbers of the chart.
function moveDrawings(d, hb, hSec, cb, cSec) {
  if (!cb.length || !hb.length) return {};
  const nh = hb.length, nc = cb.length;
  const at = (x) => {
    const i = Math.floor(x);
    const t = x >= nh - 1 ? hb[nh - 1].time + (x - nh + 1) * hSec : x <= 0 ? hb[0].time + x * hSec : hb[i].time + (x - i) * (hb[i + 1].time - hb[i].time);
    if (t >= cb[nc - 1].time) return nc - 1 + (t - cb[nc - 1].time) / cSec;
    if (t <= cb[0].time) return (t - cb[0].time) / cSec;
    let lo = 0, hi = nc - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (cb[m].time <= t) lo = m;
      else hi = m;
    }
    return lo + (t - cb[lo].time) / (cb[hi].time - cb[lo].time);
  };
  const span = (o) => ({ ...o, x1: at(o.x1), x2: at(o.x2) });
  return { lines: (d.lines || []).map(span), boxes: (d.boxes || []).map(span), labels: (d.labels || []).map((l) => ({ ...l, x: at(l.x) })) };
}

function mapToChart(res, hb, htf, cb, ctf) {
  const hSec = parseTf(htf).seconds, cSec = parseTf(ctf).seconds;
  const end = (j) => (j + 1 < hb.length ? hb[j + 1].time : hb[j].time + hSec);
  const idx = new Array(cb.length).fill(-1);
  let j = -1;
  for (let i = 0; i < cb.length; i++) {
    const cEnd = cb[i].time + cSec;
    while (j + 1 < hb.length && end(j + 1) <= cEnd) j++;
    idx[i] = j + 1 === hb.length - 1 && cb[i].time >= hb[hb.length - 1].time ? hb.length - 1 : j;
  }
  const out = {};
  for (const [k, v] of Object.entries(res)) {
    if (k === "markers") continue;
    if (k === "tables") { out[k] = v; continue; } // not one value per bar, so not mapped
    if (k === "drawings") { out[k] = moveDrawings(v, hb, hSec, cb, cSec); continue; }
    if (k === "vlines") { out[k] = v.map((l) => (l.ahead ? { ...l, ahead: (l.ahead * hSec) / cSec } : l)); continue; }
    // Per-output colours and breaks ({ key: [per bar] }) map bar by bar like the values.
    if ((k === "lineColors" || k === "breaks") && v && !Array.isArray(v) && typeof v === "object")
      out[k] = Object.fromEntries(
        Object.entries(v).map(([kk, arr]) => [kk, Array.isArray(arr) ? idx.map((x) => (x >= 0 ? arr[x] : null)) : arr]),
      );
    else out[k] = Array.isArray(v) && v.length >= hb.length ? idx.map((x) => (x >= 0 ? v[x] : NaN)) : v;
  }
  return out;
}

export class ChartPane {
  constructor(app, el, cfg) {
    this.app = app;
    this.el = el;
    this.cfg = {
      symbol: "BINANCE:BTCUSDT",
      tf: "1D",
      type: "candles",
      indicators: [],
      compare: [],
      log: false,
      ...cfg,
    };
    this.bars = [];
    this.shown = [];
    this.times = [];
    this.indSeries = new Map();
    this.indResults = {};
    this.compareSeries = new Map();
    this.extraMarkers = [];
    this.replay = null;
    el.innerHTML =
      '<div class="chart"></div><div class="legend"></div><div class="pane-msg hidden"></div><div class="bar-clock hidden" title="Time until this candle closes"></div><div class="range-bar"></div><div class="ind-tables"></div>';
    this.chartEl = el.querySelector(".chart");
    this.legendEl = el.querySelector(".legend");
    this.tablesEl = el.querySelector(".ind-tables");
    this.msgEl = el.querySelector(".pane-msg");
    this.clockEl = el.querySelector(".bar-clock");
    this.buildRangeBar(el.querySelector(".range-bar"));
    this.createChart();
    buildPaneExtras(this, el);
    el.addEventListener("mousedown", () => app.setActive(this), true);
    this.clockTimer = setInterval(() => this.updateClock(), 1000);
  }

  // ---------- quick date ranges and the session clock ----------
  buildRangeBar(bar) {
    bar.innerHTML =
      RANGES.map(
        ([k]) =>
          `<button data-range="${k}" title="${k === "All" ? "Show every loaded bar" : `Show the last ${k === "YTD" ? "year to date" : k}`}">${k}</button>`,
      ).join("") + '<span class="spacer"></span><span class="session-clock"></span>';
    this.sessionEl = bar.querySelector(".session-clock");
    bar.addEventListener("click", (e) => {
      const k = e.target.closest("[data-range]")?.dataset.range;
      if (k) this.showRange(k);
    });
  }

  async showRange(key) {
    const r = RANGES.find((x) => x[0] === key);
    if (!r || !this.bars.length) return;
    if (this.replay) return this.app.toast("Exit replay first.");
    const ts = this.chart.timeScale();
    if (r[1] === Infinity) {
      ts.setVisibleLogicalRange({ from: 0, to: this.shown.length + 8 });
      return;
    }
    const now = Date.now() / 1000;
    const span = r[1] ?? now - Date.UTC(new Date().getUTCFullYear(), 0, 1) / 1000;
    const count = span / parseTf(this.cfg.tf).seconds;
    if ((count < 20 || count > (this.app.settings.bars || 3000)) && r[2] !== this.cfg.tf) {
      this.cfg.tf = r[2];
      this.app.syncToolbar();
      this.app.persist();
      await this.load();
    }
    if (!this.shown.length) return;
    const end = this.bars.at(-1).time + parseTf(this.cfg.tf).seconds;
    const from = this.logicalOf(end - span);
    if (from < -1) this.app.toast(`Only part of that range is loaded for ${ticker(this.cfg.symbol)} on ${this.cfg.tf}.`);
    ts.setVisibleLogicalRange({ from: Math.max(-1, from), to: this.shown.length + 3 });
  }

  // When the newest bar closes, in UTC seconds, or null when no countdown fits (replay, a closed
  // market, or a daily bar on a market that doesn't close at midnight).
  barEnd() {
    const b = this.bars.at(-1);
    if (!b || this.replay || !TIME_TYPES.includes(this.cfg.type)) return null;
    const { seconds } = parseTf(this.cfg.tf);
    const end = barClose(b.time, this.cfg.tf);
    const now = Date.now() / 1000;
    if (now < b.time || now >= end) return null;
    if (seconds >= 86400 && !ALL_DAY.includes(exchange(this.cfg.symbol))) return null;
    return end;
  }

  queueClock() {
    if (this.clockQueued) return;
    this.clockQueued = true;
    requestAnimationFrame(() => {
      this.clockQueued = false;
      this.updateClock();
    });
  }

  // The countdown sits on the price scale just under the last-price label, like the label's tail.
  updateClock() {
    const ev = nextSessionEvent();
    if (this.sessionEl)
      this.sessionEl.textContent = ev ? `${ev.session.name} ${ev.kind === "open" ? "opens" : "closes"} in ${fmtWait(ev.time - Date.now() / 1000)}` : "";
    const el = this.clockEl,
      last = this.shown.at(-1),
      end = this.barEnd();
    const y = end && last && this.lookNow ? this.main.priceToCoordinate(last.close) : null;
    const h = this.chart.panes()[0]?.getHeight() ?? 0;
    if (y == null || y < 0 || y > h - 26 || !this.lookNow.countdown) {
      el.classList.add("hidden");
      return;
    }
    const candle = ["candles", "hollow", "bars", "heikin", "columns"].includes(this.cfg.type);
    el.classList.remove("hidden");
    el.textContent = fmtClock(end - Date.now() / 1000);
    el.style.top = `${Math.round(y) + 10}px`;
    el.style.width = `${this.chart.priceScale("right").width()}px`;
    // an indicator's candle colour (Pine's barcolor) wins, so the countdown matches the price label
    el.style.background = candle
      ? this.barColorAt?.get(last.time) || (last.close >= last.open ? this.lookNow.up : this.lookNow.down)
      : this.lookNow.line;
  }

  // ---------- setup ----------
  look() {
    return chartLook(this.app.settings.look, {
      up: css("--up"),
      down: css("--down"),
      bg: css("--bg"),
      line: css("--accent"),
      gridColor: css("--grid"),
      text: css("--text"),
    });
  }

  themeOptions() {
    const L = this.look();
    return {
      layout: {
        background: { type: "solid", color: L.bg },
        textColor: L.text,
        fontSize: 11,
        panes: {
          separatorColor: css("--border"),
          separatorHoverColor: css("--accent-soft"),
          enableResize: true,
        },
      },
      grid: {
        vertLines: { color: L.gridColor, visible: L.vertGrid },
        horzLines: { color: L.gridColor, visible: L.horzGrid },
      },
      rightPriceScale: { borderColor: css("--border") },
      timeScale: { borderColor: css("--border") },
    };
  }

  createChart() {
    this.chart = LW.createChart(this.chartEl, {
      autoSize: true,
      ...this.themeOptions(),
      crosshair: { mode: LW.CrosshairMode.Normal },
      timeScale: {
        borderColor: css("--border"),
        rightOffset: 8,
        timeVisible: true,
        secondsVisible: false,
      },
      localization: { priceFormatter: (p) => fmtPrice(p) },
    });
    this.chart.subscribeCrosshairMove((p) => this.onCrosshair(p));
    this.chart.timeScale().subscribeVisibleLogicalRangeChange(() => this.queueClock());
    this.chart.subscribeClick((p) => {
      if (this.app.tool === "cursor") this.onClick(p);
    });
    // Lightweight Charts drops a second click that lands within 500ms of the first (it waits for a
    // double-click), so drawing tools read native clicks instead.
    this.chartEl.addEventListener("click", (e) => {
      if (this.app.tool === "cursor" || this.skipClick) return;
      const r = this.chartEl.getBoundingClientRect();
      const x = e.clientX - r.left,
        y = e.clientY - r.top;
      const inPlot =
        x >= 0 &&
        x <= this.chart.timeScale().width() &&
        y >= 0 &&
        y <= this.chart.panes()[0].getHeight();
      this.onClick({
        point: inPlot ? { x, y } : undefined,
        logical: inPlot ? this.chart.timeScale().coordinateToLogical(x) : null,
        paneIndex: 0,
        mods: e,
      });
    });
    this.chartEl.addEventListener("mousemove", (e) => (this.mods = e), true);
    // double-click or double-tap a drawing: its settings
    this.chartEl.addEventListener("dblclick", (e) => this.openDrawingAt(e.clientX, e.clientY, 7));
    this.chartEl.addEventListener("mousedown", (e) => (this.app.tool === "cursor" ? this.startDrag(e) : pressDrag(this, e)), true);
    // Fingers. The chart library swallows taps, so with a drawing tool it must not see them; then
    // the browser sends the ordinary click the tools read. A selected drawing can be dragged.
    this.chartEl.addEventListener("touchstart", (e) => {
      app.setActive(this);
      if (app.tool !== "cursor") {
        if (!aimTouch(this, e)) e.stopPropagation();
      } else if (e.touches.length === 1) {
        watchDoubleTap(this, e);
        this.startDrag(e);
      }
    }, { capture: true, passive: false });
    this.drawings = new DrawingLayer(this);
    this.makeMainSeries();
    // big faded "SYMBOL · TF" behind the candles (not part of the data, so never in the CSV)
    try {
      this.watermark = LW.createTextWatermark(this.chart.panes()[0], {
        horzAlign: "center",
        vertAlign: "center",
        lines: [{ text: "", color: "rgba(255,255,255,0.04)", fontSize: 48, fontStyle: "bold" }],
      });
    } catch {
      this.watermark = null;
    }
  }

  updateWatermark() {
    if (!this.watermark) return;
    const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(this.lookNow.bg || "");
    // dark text on a light background, white on a dark one
    const light = hex && (0.299 * parseInt(hex[1], 16) + 0.587 * parseInt(hex[2], 16) + 0.114 * parseInt(hex[3], 16)) > 140;
    this.watermark.applyOptions({
      lines: [{
        text: `${ticker(this.cfg.symbol)} · ${this.cfg.tf}`,
        color: light ? "rgba(0,0,0,0.05)" : "rgba(255,255,255,0.04)",
        fontSize: 48,
        fontStyle: "bold",
      }],
    });
  }

  applyTheme() {
    this.chart.applyOptions(this.themeOptions());
    this.mainType = null;
    this.render(false);
  }

  makeMainSeries() {
    for (const vp of this.vpPrims || []) { try { this.main?.detachPrimitive(vp); } catch { /* gone */ } }
    this.vpPrims = [];
    if (this.main) {
      this.main.detachPrimitive(this.drawings);
      this.chart.removeSeries(this.main);
    }
    if (this.volume) {
      this.chart.removeSeries(this.volume);
      this.volume = null;
    }
    const L = this.look();
    const { up, down } = L,
      accent = L.line; // line, area and step charts: Settings > Chart look > Line colour
    const t = this.cfg.type;
    const common = { priceLineVisible: L.priceLine, lastValueVisible: true };
    if (t === "bars")
      this.main = this.chart.addSeries(LW.BarSeries, {
        ...common,
        upColor: up,
        downColor: down,
      });
    else if (["line", "linemarkers", "step", "kagi"].includes(t))
      this.main = this.chart.addSeries(LW.LineSeries, {
        ...common,
        color: accent,
        lineWidth: 2,
        lineType: t === "step" || t === "kagi" ? 1 : 0,
        pointMarkersVisible: t === "linemarkers",
      });
    else if (t === "area")
      this.main = this.chart.addSeries(LW.AreaSeries, {
        ...common,
        lineColor: accent,
        topColor: `${accent}59`, // the line colour at 35% and 2%
        bottomColor: `${accent}05`,
        lineWidth: 2,
      });
    else if (t === "baseline")
      this.main = this.chart.addSeries(LW.BaselineSeries, {
        ...common,
        topLineColor: up,
        bottomLineColor: down,
        topFillColor1: "rgba(8,153,129,0.25)",
        topFillColor2: "rgba(8,153,129,0.02)",
        bottomFillColor1: "rgba(242,54,69,0.02)",
        bottomFillColor2: "rgba(242,54,69,0.25)",
      });
    else if (t === "columns")
      this.main = this.chart.addSeries(LW.HistogramSeries, { ...common });
    else if (t === "hollow")
      this.main = this.chart.addSeries(LW.CandlestickSeries, {
        ...common,
        upColor: "rgba(0,0,0,0)",
        downColor: down,
        borderUpColor: up,
        borderDownColor: down,
        wickUpColor: up,
        wickDownColor: down,
        borderVisible: true,
      });
    else
      this.main = this.chart.addSeries(LW.CandlestickSeries, {
        ...common,
        upColor: up,
        downColor: down,
        borderVisible: L.borders,
        borderUpColor: up,
        borderDownColor: down,
        wickVisible: L.wicks,
        wickUpColor: up,
        wickDownColor: down,
      });
    this.main.attachPrimitive(this.drawings);
    this.markers = LW.createSeriesMarkers(this.main, []);
    this.mainType = t;
    if (
      !PRICE_ONLY.includes(t) &&
      this.app.settings.volume !== false
    ) {
      this.volume = this.chart.addSeries(LW.HistogramSeries, {
        priceScaleId: "vol",
        priceFormat: { type: "volume" },
        lastValueVisible: false,
        priceLineVisible: false,
      });
      this.chart
        .priceScale("vol")
        .applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    }
  }

  // ---------- time helpers (drawings, legend, markers all go through these) ----------
  get shift() {
    return isIntraday(this.cfg.tf) && !this.app.settings.utc
      ? -new Date().getTimezoneOffset() * 60
      : 0;
  }
  get step() {
    return this.times.length > 1
      ? this.times.at(-1) - this.times.at(-2)
      : parseTf(this.cfg.tf).seconds;
  }
  toChart(t) {
    return t + this.shift;
  }

  logicalOf(utc) {
    return logicalIn(this.times, utc + this.shift, this.step);
  }

  // the price scale on screen: percentage (compare) is straight in price too
  get chartMath() {
    return this.cfg.log && !this.cfg.compare.length ? "log" : "arith";
  }

  timeOfLogical(l) {
    const T = this.times,
      n = T.length;
    if (!n) return null;
    let t;
    if (l <= 0) t = T[0] + l * this.step;
    else if (l >= n - 1) t = T[n - 1] + (l - (n - 1)) * this.step;
    else {
      const i = Math.floor(l);
      t = T[i] + (l - i) * (T[i + 1] - T[i]);
    }
    return t - this.shift;
  }

  // `ahead`: that many bars further right, which can be past the last bar.
  // The library only places whole bar numbers (anything between returns 0), so in-between times,
  // like a daily point on a weekly chart, are worked out from the bars either side.
  timeToX(utc, ahead = 0) {
    const l = this.logicalOf(utc);
    if (l == null) return null;
    return this.logicalToX(l + ahead);
  }

  // the x of a candle number, which can be fractional or past either end
  logicalToX(at) {
    if (!Number.isFinite(at)) return null;
    const ts = this.chart.timeScale(),
      i = Math.floor(at + 1e-6),
      f = at - i;
    const a = ts.logicalToCoordinate(i);
    if (a == null || f < 1e-6) return a;
    const b = ts.logicalToCoordinate(i + 1);
    return b == null ? null : a + (b - a) * f;
  }

  // ---------- which drawings the chart holds ----------
  // They belong to `drawSymbol`, which changes as soon as the symbol does. `dataSymbol` is what
  // the candles show; while the two differ, drawings are hidden and can't be changed.
  setDrawingSymbol(symbol) {
    if (symbol !== this.drawSymbol) {
      this.drawSymbol = symbol;
      this.drawings.temp = null;
      this.drawings.selected = null;
    }
    this.showDrawings();
  }
  showDrawings() {
    if (!this.drawSymbol) return;
    const id = this.drawings.selected?.id;
    this.drawBase = this.app.getDrawings(this.drawSymbol);
    this.drawings.items = structuredClone(this.drawBase);
    this.drawings.selected = this.drawings.items.find((d) => d.id === id) || null;
    this.drawings.update();
  }
  saveDrawings() {
    this.app.saveDrawings(this.drawSymbol, this.drawings.items, this.drawBase);
  }
  syncSel() {
    syncToolbar(this);
  }
  get drawReady() {
    return this.drawSymbol === this.dataSymbol;
  }

  formatPrice(v) {
    return fmtPrice(v);
  }

  // ---------- data ----------
  async load({ keepView = false } = {}) {
    const token = (this.loadToken = {});
    this.stopLive();
    this.showMsg(`Loading ${ticker(this.cfg.symbol)}…`);
    this.el.classList.add("loading"); // soft fade until the new data is drawn
    this.setDrawingSymbol(this.cfg.symbol);
    try {
      const limit = this.app.settings.bars || 3000;
      const r = await api.candles(this.cfg.symbol, this.cfg.tf, limit);
      if (token !== this.loadToken) return;
      this.cfg.symbol = r.symbol;
      this.provider = r.provider;
      this.notes = r.notes || [];
      this.bars = r.candles;
      this.mtf = {};
      this.futures = null;
      this.frames = {};
      this.others = {};
      this.replay = null;
      this.el.querySelector(".replay-bar")?.remove();
      this.dataSymbol = r.symbol;
      this.setDrawingSymbol(r.symbol);
      this.showMsg(
        this.bars.length ? "" : "No data for this symbol and timeframe.",
      );
      await this.loadCompare();
      this.render(!keepView);
      this.el.classList.remove("loading");
      this.startLive();
      this.app.onPaneLoaded(this);
    } catch (e) {
      if (token !== this.loadToken) return;
      this.el.classList.remove("loading");
      this.bars = [];
      this.render(true);
      this.showMsg(
        `Couldn't load ${esc(this.cfg.symbol)} on ${esc(this.cfg.tf)}.\n${esc(e.message)}`,
      );
    }
  }

  async loadCompare() {
    this.compareData = {};
    await Promise.all(
      this.cfg.compare.map(async (sym) => {
        try {
          this.compareData[sym] = (
            await api.candles(sym, this.cfg.tf, this.app.settings.bars || 3000)
          ).candles;
        } catch {
          this.compareData[sym] = [];
        }
      }),
    );
  }

  showMsg(text) {
    this.msgEl.classList.toggle("hidden", !text);
    this.msgEl.innerHTML = esc(text).replace(/\n/g, "<br>");
  }

  visibleBars() {
    const raw = this.replay
      ? this.bars.slice(0, this.replay.index + 1)
      : this.bars;
    switch (this.cfg.type) {
      case "heikin":
        return heikinAshi(raw);
      case "renko":
        return renko(raw);
      case "linebreak":
        return lineBreak(raw);
      case "range":
        return rangeBars(raw);
      case "kagi":
        return kagi(raw);
      case "pnf":
        return pointFigure(raw);
      default:
        return raw;
    }
  }

  pointFor(b) {
    const time = this.toChart(b.time);
    switch (this.mainType) {
      case "line":
      case "linemarkers":
      case "step":
      case "area":
      case "baseline":
        return { time, value: b.close };
      case "kagi":
        return { time, value: b.close, color: b.color };
      case "columns":
        return {
          time,
          value: b.close,
          color: b.close >= b.open ? this.lookNow.up : this.lookNow.down,
        };
      default: {
        const c = this.barColorAt?.get(b.time);
        return { time, open: b.open, high: b.high, low: b.low, close: b.close, ...(c ? (this.mainType === "bars" ? { color: c } : { color: c, borderColor: c, wickColor: c }) : {}) };
      }
    }
  }

  volPoint(b) {
    return {
      time: this.toChart(b.time),
      value: b.volume || 0,
      color: (b.close >= b.open ? this.lookNow.up : this.lookNow.down) + "73",
    };
  }

  // `live`: only the bars moved (a tick, a replay step), so indicator lines update in place.
  render(resetView, live = false) {
    this.lookNow = this.look();
    const prevRange = this.chart.timeScale().getVisibleLogicalRange();
    const atEnd =
      prevRange && this.shown.length && prevRange.to >= this.shown.length - 3;
    if (
      this.mainType !== this.cfg.type ||
      !!this.volume !==
        (!PRICE_ONLY.includes(this.cfg.type) &&
          this.app.settings.volume !== false)
    )
      this.makeMainSeries();
    this.shown = this.visibleBars();
    this.times = this.shown.map((b) => this.toChart(b.time));
    const last = this.shown.at(-1)?.close || 1;
    const precision = last >= 100 ? 2 : last >= 1 ? 4 : last >= 0.01 ? 6 : 8;
    this.main.applyOptions({
      priceFormat: { type: "price", precision, minMove: 1 / 10 ** precision },
    });
    if (this.cfg.type === "baseline" && this.shown.length)
      this.main.applyOptions({
        baseValue: {
          type: "price",
          price: this.shown[Math.max(0, this.shown.length - 150)].close,
        },
      });
    this.main.setData(this.shown.map((b) => this.pointFor(b)));
    this.volume?.setData(this.shown.map((b) => this.volPoint(b)));
    this.chart.applyOptions({
      timeScale: {
        timeVisible: isIntraday(this.cfg.tf),
        secondsVisible: parseTf(this.cfg.tf).seconds < 60,
      },
    });
    this.chart.priceScale("right").applyOptions({
      mode: this.cfg.compare.length
        ? LW.PriceScaleMode.Percentage
        : this.cfg.log
          ? LW.PriceScaleMode.Logarithmic
          : LW.PriceScaleMode.Normal,
    });
    this.renderCompare();
    if (live) this.refreshIndicators();
    else this.renderIndicators();
    this.drawings.update();
    const centre = this.app.settings.centreLast || 0;
    if (this.shown.length && (resetView || this.replay || atEnd))
      this.chart.timeScale().setVisibleLogicalRange(
        viewRange(this.shown.length, {
          reset: resetView,
          width: prevRange ? prevRange.to - prevRange.from : 160,
          centre,
          ahead: this.indicatorsAhead(),
        }),
      );
    this.updateLegend();
    this.updateWatermark();
    this.queueClock();
  }

  renderCompare() {
    for (const s of this.compareSeries.values()) this.chart.removeSeries(s);
    this.compareSeries.clear();
    const palette = ["#ff9800", "#e91e63", "#00bcd4", "#8bc34a", "#9c27b0"];
    this.cfg.compare.forEach((sym, k) => {
      const data = (this.compareData?.[sym] || []).filter(
        (b) => !this.replay || b.time <= this.shown.at(-1)?.time,
      );
      const s = this.chart.addSeries(LW.LineSeries, {
        color: palette[k % palette.length],
        lineWidth: 2,
        priceLineVisible: false,
        title: ticker(sym),
      });
      s.setData(
        data.map((b) => ({ time: this.toChart(b.time), value: b.close })),
      );
      this.compareSeries.set(sym, s);
    });
  }

  // Indicator values for one instance: on the chart's bars, on another indicator's output
  // (source "ind:<uid>:<output>"), or on a higher timeframe mapped back without look-ahead.
  computeIndicator(ind, bars) {
    // Scripts can read p.chartSymbol (to know the market's hours, say) and p.chartTf; neither is saved.
    ind = { ...ind, params: { ...ind.params, chartSymbol: this.cfg.symbol, chartTf: ind.tf || this.cfg.tf } };
    const tfs = framesOf(ind.id, ind.params);
    if (tfs.length) ind.params.frames = this.framesNow(tfs, bars);
    const syms = symbolsOf(ind.id, ind.params);
    if (syms.length) ind.params.symbols = this.symbolsNow(syms, bars);
    if (wantsCompany(ind.id, ind.params)) ind.params.company = this.companyNow();
    const src = String(ind.params?.source || "");
    if (ind.tf && ind.tf !== this.cfg.tf) {
      const h = this.mtf[ind.tf];
      if (!h) { this.loadMtf(ind.tf); return { pending: true }; }
      if (h.error) return { error: h.error };
      let hb = h.bars;
      if (this.replay && bars.length) {
        // replay: only higher-timeframe bars that had finished by the replayed bar
        const cEnd = bars.at(-1).time + parseTf(this.cfg.tf).seconds, hs = parseTf(ind.tf).seconds;
        hb = hb.filter((x, j) => (j + 1 < hb.length ? hb[j + 1].time : x.time + hs) <= cEnd);
      }
      if (!hb.length) return {};
      if (BY_ID[ind.id].futures) {
        const f = this.futuresNow();
        if (!f.data) return f;
        hb = withFutures(hb, f.data);
      }
      const res = compute(ind.id, hb, src.startsWith("ind:") ? { ...ind.params, source: "close" } : ind.params);
      return mapToChart(res, hb, ind.tf, bars, this.cfg.tf);
    }
    if (src.startsWith("ind:")) {
      const [, uid, key] = src.split(":");
      const vals = this.indResults[uid]?.[key];
      if (!Array.isArray(vals)) return { error: "Its source indicator is missing" };
      const synth = bars.map((x, i) => { const v = vals[i]; return { ...x, open: v, high: v, low: v, close: v }; });
      return compute(ind.id, synth, { ...ind.params, source: "close" });
    }
    if (BY_ID[ind.id].futures) {
      const f = this.futuresNow();
      return f.data ? compute(ind.id, withFutures(bars, f.data), ind.params) : f;
    }
    return compute(ind.id, bars, ind.params);
  }

  // Funding and open interest for this chart: { data }, or { pending } / { error } until it's here.
  futuresNow() {
    if (!this.futures) this.loadFutures();
    const { data, error } = this.futures;
    return data ? { data } : error ? { error } : { pending: true };
  }

  async loadFutures() {
    const token = this.loadToken;
    const first = !this.futures?.data, before = this.futures?.error;
    this.futures = { ...this.futures, at: Date.now() };
    let next;
    try {
      next = { data: await api.futures(this.cfg.symbol, this.cfg.tf, this.bars[0]?.time || 0) };
    } catch (e) {
      next = this.futures?.data ? { data: this.futures.data } : { error: e.message };
    }
    if (token !== this.loadToken) return; // the chart moved to another symbol or timeframe
    this.futures = { ...next, at: Date.now() };
    if (next.error && next.error === before) return; // still no data: nothing new to draw
    if (first) return this.render(false);
    this.refreshIndicators();
    this.updateLegend();
  }

  // Finished candles of the other timeframes an indicator lists in its `frames`: { "4h": [...] }.
  // One that is still loading is missing; one this symbol doesn't have is null.
  framesNow(tfs, bars) {
    this.frames ||= {};
    const want = tfs.filter((tf) => !this.frames[tf]);
    if (want.length) this.loadFrames(want);
    const until = this.replay && bars.length ? barClose(bars.at(-1).time, this.cfg.tf) : 0;
    const out = {};
    for (const tf of tfs) {
      const h = this.frames[tf];
      if (h?.at) out[tf] = !h.bars ? null : until ? finishedBars(h.bars, tf, until) : h.done;
    }
    return out;
  }

  // Loads several timeframes together and redraws once. Each is due again a few seconds (the server's
  // cache) after its newest candle closes; while nothing trades it is asked for less and less.
  async loadFrames(tfs) {
    const token = this.loadToken, frames = this.frames;
    for (const tf of tfs) frames[tf] = { ...frames[tf], busy: true };
    await Promise.all(tfs.map(async (tf) => {
      let h;
      try {
        const bars = (await api.candles(this.cfg.symbol, tf, 500)).candles;
        const at = Date.now();
        const idle = at - (bars.length ? barClose(bars.at(-1).time, tf) * 1000 : 0);
        h = { bars, at, done: finishedBars(bars, tf, at / 1000), due: idle < 0 ? at - idle + 6000 : at + Math.min(300000, Math.max(15000, idle / 2)) };
      } catch {
        h = { ...frames[tf], busy: false, at: Date.now(), due: Date.now() + 60000 }; // keep what was there
      }
      frames[tf] = h;
    }));
    if (token !== this.loadToken || frames !== this.frames) return; // the chart moved on
    this.refreshIndicators();
    this.updateLegend();
  }

  // Candles of the other symbols an indicator lists in its `symbols`, on the chart's timeframe:
  // { "BINANCE:ETHUSDT": [...] }. Missing while they load, null for a symbol that has none.
  symbolsNow(list, bars) {
    this.others ||= {};
    const now = Date.now();
    const sec = parseTf(this.cfg.tf).seconds;
    for (const s of list) if (!this.others[s]?.busy && now >= (this.others[s]?.due ?? 0)) this.loadOther(s, sec);
    const last = bars.at(-1)?.time ?? Infinity;
    const out = {};
    for (const s of list) {
      const h = this.others[s];
      if (h && "bars" in h) out[s] = h.bars && this.replay ? h.bars.filter((b) => b.time <= last) : h.bars;
    }
    return out;
  }

  async loadOther(sym, sec) {
    const token = this.loadToken, others = this.others, had = others[sym];
    others[sym] = { ...had, busy: true };
    let next;
    try {
      // Everything the first time, then only the newest candles.
      const fresh = (await api.candles(sym, this.cfg.tf, had?.bars ? 20 : this.app.settings.bars || 3000)).candles;
      const keep = had?.bars && fresh.length ? had.bars.filter((b) => b.time < fresh[0].time) : [];
      next = { bars: keep.length ? [...keep, ...fresh] : fresh, due: Date.now() + Math.min(60000, Math.max(10000, sec * 250)) };
    } catch {
      next = { bars: had?.bars ?? null, due: Date.now() + 120000 };
    }
    if (token !== this.loadToken || others !== this.others) return; // the chart moved on
    others[sym] = next;
    if (had?.bars) return; // the next price tick draws it
    this.refreshIndicators();
    this.updateLegend();
  }

  // What the Financials tab knows about this company or coin: { stats: { "Market Cap": "..." } },
  // missing while it loads, null when there's nothing.
  companyNow() {
    const sym = this.cfg.symbol;
    if (this.company?.symbol === sym) return this.company.data;
    const mine = (this.company = { symbol: sym, data: undefined });
    api.get(`/api/financials?symbol=${encodeURIComponent(sym)}&frequency=quarterly`)
      .then((r) => ({ stats: Object.fromEntries((r?.stats || []).map((s) => [s.label, String(s.value)])) }), () => null)
      .then((data) => {
        mine.data = data;
        if (this.company !== mine || this.cfg.symbol !== sym) return;
        this.refreshIndicators();
        this.updateLegend();
      });
    return undefined;
  }

  async loadMtf(tf) {
    this.mtfLoading ||= {};
    if (this.mtfLoading[tf]) return;
    this.mtfLoading[tf] = true;
    try {
      if (parseTf(tf).seconds < parseTf(this.cfg.tf).seconds) throw new Error(`Pick a timeframe at or above the chart's (${this.cfg.tf})`);
      const r = await api.candles(this.cfg.symbol, tf, 2000);
      this.mtf[tf] = { bars: r.candles, at: Date.now() };
    } catch (e) {
      this.mtf[tf] = { error: e.message, at: Date.now() };
    }
    delete this.mtfLoading[tf];
    this.render(false);
  }

  renderIndicators() {
    for (const list of this.indSeries.values())
      for (const s of list) {
        try { this.chart.removeSeries(s); } catch { /* already gone */ }
      }
    this.indSeries.clear();
    for (const vp of this.vpPrims || []) { try { this.main.detachPrimitive(vp); } catch { /* gone with the series */ } }
    this.vpPrims = [];
    while (this.chart.panes().length > 1) this.chart.removePane(this.chart.panes().length - 1);
    this.indResults = {};
    this.mtf ||= {};
    const bars = this.shown, n = bars.length;
    const timeAt = this.timeAtFn();
    const ordered = this.orderedIndicators();
    let paneIdx = 0;
    const paneOf = {};
    const markers = [];
    const barColorAt = new Map();
    const tables = [];
    const shape = [];
    // Fills and tints read their arrays when they draw, so live ticks can hand them new ones.
    this.liveFills = [];
    this.liveTints = [];
    this.liveVlines = [];
    this.liveDrawings = [];
    // Pine's bgcolor(): on the price chart the tint hangs off the candles, so it's detached with
    // the volume profiles on the next render; in an indicator's own pane it goes with its series.
    const tint = (series, colors, uid) => {
      const t = new BackgroundTint(this, colors);
      series.attachPrimitive(t);
      if (series === this.main) this.vpPrims.push(t);
      this.liveTints.push({ prim: t, uid });
    };
    for (const ind of ordered) {
      const def = BY_ID[ind.id];
      if (!def) continue;
      let res;
      try { res = n ? this.computeIndicator(ind, bars) : {}; } catch (e) { res = { error: e.message }; }
      this.indResults[ind.uid] = res;
      shape.push(this.indShape(ind, def, res));
      if (this.indicatorOff(ind) || !n) continue;
      markers.push(...this.indMarkers(ind, res));
      if (Array.isArray(res.barColors) && !ind.tf)
        res.barColors.forEach((c, i) => c && i < n && barColorAt.set(bars[i].time, c));
      if (res.volumeProfile) {
        const vp = new VolumeProfile(this, res.volumeProfile);
        this.main.attachPrimitive(vp);
        this.vpPrims.push(vp);
      }
      if (res.rangeProfile) {
        const rp = new RangeVolumeProfile(this, res.rangeProfile);
        this.main.attachPrimitive(rp);
        this.vpPrims.push(rp);
      }
      if (res.sessionProfile) {
        const sp = new SessionVolumeProfile(this, res.sessionProfile);
        sp.keyOf = periodKey;
        sp.tfSeconds = parseTf(this.cfg.tf).seconds;
        this.main.attachPrimitive(sp);
        this.vpPrims.push(sp);
      }
      if (Array.isArray(res.vlines)) {
        const vl = new VerticalLines(this, res.vlines);
        this.main.attachPrimitive(vl);
        this.vpPrims.push(vl);
        this.liveVlines.push({ prim: vl, uid: ind.uid });
      }
      if (res.drawings) {
        const dr = new IndicatorDrawings(this, res.drawings);
        this.main.attachPrimitive(dr);
        this.vpPrims.push(dr);
        this.liveDrawings.push({ prim: dr, uid: ind.uid });
      }
      // A tint and tables that a script with its own pane puts on the price chart (force_overlay).
      if (Array.isArray(res.priceBgColors) && res.priceBgColors.some((c) => typeof c === "string" && c)) {
        const t = new BackgroundTint(this, res.priceBgColors);
        this.main.attachPrimitive(t);
        this.vpPrims.push(t);
        this.liveTints.push({ prim: t, uid: ind.uid, key: "priceBgColors" });
      }
      const outs = this.indOuts(def, ind, res);
      const bg = Array.isArray(res.bgColors) && res.bgColors.some((c) => typeof c === "string" && c) ? res.bgColors : null;
      const boxes = Array.isArray(res.tables) ? res.tables : [];
      const src = String(ind.params?.source || "");
      const parentPane = src.startsWith("ind:") ? paneOf[src.split(":")[1]] : undefined;
      if (!outs.length) {
        // Nothing to plot, but a price-chart indicator can still tint the background or show a table.
        if (def.overlay && parentPane === undefined) {
          if (bg) tint(this.main, bg, ind.uid);
          for (const t of boxes) tables.push({ ...t, pane: 0 });
        } else for (const t of boxes) if (t.pane === "price") tables.push({ ...t, pane: 0 });
        continue;
      }
      // Outputs marked `overlay` go on the price chart even when the script has its own pane; if
      // nothing is left for that pane, it isn't made.
      const onPrice = !def.overlay && outs.every((o) => o.overlay);
      const pane = parentPane !== undefined ? parentPane : def.overlay || onPrice ? 0 : ++paneIdx;
      paneOf[ind.uid] = pane;
      const list = [];
      // Display choices from the Style tab (only what differs from the default is saved).
      const prec = ind.display?.precision;
      const fixed = Number.isInteger(prec) && prec >= 0 && prec <= 8 ? prec : null;
      for (const out of outs) {
        // The old settings box saved every colour on Apply, so a saved colour equal to the output's
        // default isn't a real choice and mustn't override the script's own per-level colours.
        const userColor = this.userColor(ind, out);
        const color = userColor || out.color;
        const look = { ...res.styles?.[out.key], ...ind.styles?.[out.key] };
        const lineStyle = { dashed: LW.LineStyle.Dashed, dotted: LW.LineStyle.Dotted }[look.style] ?? LW.LineStyle.Solid;
        const at = out.overlay && !def.overlay ? 0 : pane;
        const opts = {
          ...(def.noAutoscale ? { autoscaleInfoProvider: () => null } : {}),
          ...(def.volumeFormat ? { priceFormat: { type: "volume" } } : fixed !== null ? { priceFormat: { type: "price", precision: fixed, minMove: 1 / 10 ** fixed } } : {}),
          color,
          priceLineVisible: false,
          // Key levels name themselves on the price scale ("Prev high 4.52").
          lastValueVisible: ind.display?.scaleLabels ?? (at > 0 || !!def.axisLabels),
          crosshairMarkerVisible: false,
          title: def.axisLabels ? (res.titles?.[out.key] ?? out.label) : "",
        };
        const s = out.kind === "histogram"
          ? this.chart.addSeries(LW.HistogramSeries, opts, at)
          : this.chart.addSeries(LW.LineSeries, { ...opts, lineWidth: look.width ?? out.lineWidth ?? 1, lineStyle, ...(out.dots ? { lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 1.5 } : {}) }, at);
        s.qtTitle = opts.title;
        applyData(s, this.outData(ind, out, res, timeAt, n));
        list.push(s);
      }
      // Shaded bands between two lines (Pine's fill), drawn under them in their pane.
      const shade = def.fill ? [{ from: def.fill.a, to: def.fill.b, color: def.fill.up, down: def.fill.down }] : [];
      for (const f of [...shade, ...(Array.isArray(res.fills) ? res.fills : [])]) {
        const k = outs.findIndex((o) => o.key === f.from);
        if (k < 0 || !outs.some((o) => o.key === f.to) || !Array.isArray(res[f.from]) || !Array.isArray(res[f.to])) continue;
        const band = new FillBand(this, res[f.from], res[f.to], f.color || "rgba(120,123,134,0.2)", Array.isArray(res.breaks) ? res.breaks : null, f.down);
        list[k].attachPrimitive(band);
        this.liveFills.push({ prim: band, uid: ind.uid, from: f.from, to: f.to });
      }
      const own = list[Math.max(0, outs.findIndex((o) => !o.overlay))]; // a line in its own pane
      if (bg && !onPrice) tint(pane === 0 ? this.main : own, bg, ind.uid);
      for (const t of boxes) if (t.pane === "price" || !onPrice) tables.push({ ...t, pane: t.pane === "price" ? 0 : pane });
      if (parentPane === undefined && !onPrice)
        for (const lv of levelList(def)) {
          // The Style tab can hide a level or change its value, colour and line style.
          const st = ind.levelStyles?.[lv.index] || {};
          if (st.hidden) continue;
          const lineStyle = { solid: LW.LineStyle.Solid, dotted: LW.LineStyle.Dotted }[st.style] ?? LW.LineStyle.Dashed;
          own.createPriceLine({ price: Number.isFinite(st.value) ? st.value : lv.value, color: st.color || lv.color || css("--muted"), lineWidth: 1, lineStyle, axisLabelVisible: false });
        }
      this.indSeries.set(ind.uid, list);
    }
    this.paneOfInd = paneOf;
    this.indShapeKey = shape.join("|");
    // candle colours from indicators (Pine's barcolor), only on charts drawn from the real bars
    const recolor = ["candles", "hollow", "bars"].includes(this.cfg.type) ? barColorAt : new Map();
    this.barColorKey = [...recolor].join(";");
    if (recolor.size || this.barColorAt?.size) {
      this.barColorAt = recolor;
      this.main.setData(bars.map((b) => this.pointFor(b)));
    }
    this.chart.panes().forEach((p, i) => p.setStretchFactor(i === 0 ? 1 : 0.28));
    this.setIndMarkers(markers, true);
    this.tablesKey = JSON.stringify(tables);
    this.renderTables(tables);
  }

  // Live ticks: work the indicators out again and move their lines in place. Tearing every line
  // down and building it again (renderIndicators) took ~0.5 s with a few busy indicators, which
  // froze the chart on each tick. Anything that changes what's drawn falls back to the full build.
  refreshIndicators() {
    const bars = this.shown, n = bars.length;
    if (!n || !this.indShapeKey) return this.renderIndicators();
    const timeAt = this.timeAtFn();
    const ordered = this.orderedIndicators();
    const shape = [];
    let profiles = false;
    for (const ind of ordered) {
      const def = BY_ID[ind.id];
      if (!def) continue;
      let res;
      try { res = this.computeIndicator(ind, bars); } catch (e) { res = { error: e.message }; }
      this.indResults[ind.uid] = res; // indicators built on this one read it
      shape.push(this.indShape(ind, def, res));
      if (!this.indicatorOff(ind) && (res.volumeProfile || res.rangeProfile || res.sessionProfile)) profiles = true;
    }
    // Volume profiles are drawn from the bars themselves, so they're always rebuilt.
    if (profiles || shape.join("|") !== this.indShapeKey) return this.renderIndicators();
    const markers = [], barColorAt = new Map(), tables = [];
    for (const ind of ordered) {
      const def = BY_ID[ind.id], res = this.indResults[ind.uid];
      if (!def || this.indicatorOff(ind)) continue;
      markers.push(...this.indMarkers(ind, res));
      if (Array.isArray(res.barColors) && !ind.tf)
        res.barColors.forEach((c, i) => c && i < n && barColorAt.set(bars[i].time, c));
      const outs = this.indOuts(def, ind, res);
      const list = this.indSeries.get(ind.uid) || [];
      outs.forEach((out, k) => {
        const s = list[k];
        if (!s) return;
        applyData(s, this.outData(ind, out, res, timeAt, n));
        if (def.axisLabels) {
          const title = res.titles?.[out.key] ?? out.label;
          if (s.qtTitle !== title) s.applyOptions({ title: (s.qtTitle = title) });
        }
      });
      // Tables go where the full build put them: the indicator's pane, or the price chart for an
      // overlay with no lines that isn't drawn on another indicator.
      const src = String(ind.params?.source || "");
      const onParent = src.startsWith("ind:") && this.paneOfInd[src.split(":")[1]] !== undefined;
      const pane = ind.uid in this.paneOfInd ? this.paneOfInd[ind.uid] : def.overlay && !onParent ? 0 : null;
      const onPrice = !def.overlay && pane === 0 && !onParent; // all its lines are on the price chart
      for (const t of Array.isArray(res.tables) ? res.tables : [])
        if (t.pane === "price") tables.push({ ...t, pane: 0 });
        else if (pane !== null && !onPrice) tables.push({ ...t, pane });
    }
    for (const f of this.liveFills) {
      const res = this.indResults[f.uid];
      f.prim.upper = res[f.from];
      f.prim.lower = res[f.to];
      f.prim.breaks = Array.isArray(res.breaks) ? res.breaks : null;
    }
    for (const t of this.liveTints) t.prim.colors = this.indResults[t.uid][t.key || "bgColors"];
    for (const d of this.liveDrawings) d.prim.data = this.indResults[d.uid].drawings;
    for (const v of this.liveVlines) v.prim.lines = this.indResults[v.uid].vlines;
    const recolor = ["candles", "hollow", "bars"].includes(this.cfg.type) ? barColorAt : new Map();
    const colorKey = [...recolor].join(";");
    if (colorKey !== this.barColorKey) {
      this.barColorKey = colorKey;
      this.barColorAt = recolor;
      this.main.setData(bars.map((b) => this.pointFor(b)));
    }
    this.setIndMarkers(markers);
    const tablesKey = JSON.stringify(tables);
    if (tablesKey !== this.tablesKey) {
      this.tablesKey = tablesKey;
      this.renderTables(tables);
    }
  }

  // An indicator's markers. One that names its output follows that output's checkbox and colour on
  // the Style tab.
  indMarkers(ind, res) {
    if (!res.markers || ind.tf) return [];
    return res.markers
      .filter((m) => !ind.styles?.[m.output]?.hidden)
      .map((m) => (ind.colors?.[m.output] ? { ...m, color: ind.colors[m.output] } : m));
  }

  // Indicator markers plus the app's own (trades and the like); only sent when they change.
  setIndMarkers(markers, force = false) {
    const all = [...markers, ...this.extraMarkers]
      .map((m) => ({ ...m, time: this.toChart(m.time) }))
      .filter((m) => !this.replay || m.time <= this.times.at(-1));
    all.sort((x, y) => x.time - y.time);
    const key = JSON.stringify(all);
    if (!force && key === this.markersKey) return;
    this.markersKey = key;
    this.markers.setMarkers(all);
  }

  // Bar index to chart time, running on past the last bar for lines drawn into the future.
  timeAtFn() {
    const n = this.shown.length;
    return (i) => (i < n ? this.times[i] : this.times[n - 1] + (i - n + 1) * this.step);
  }

  // Indicators built on another indicator's output go after their source.
  orderedIndicators() {
    const byUid = new Map(this.cfg.indicators.map((x) => [x.uid, x]));
    const depth = (x, seen = new Set()) => {
      const src = String(x.params?.source || "");
      if (!src.startsWith("ind:") || seen.has(x.uid)) return 0;
      seen.add(x.uid);
      const parent = byUid.get(src.split(":")[1]);
      return parent ? 1 + depth(parent, seen) : 0;
    };
    return [...this.cfg.indicators].sort((x, y) => depth(x) - depth(y));
  }

  // The outputs that get a line. On the price chart a line with no values at all (a level
  // switched off) gets none, so indicators with dozens of optional levels stay quick; outputs
  // switched off on the Style tab get none either, nor do signals (1 or 0, for alerts and the tester).
  indOuts(def, ind, res) {
    return def.outputs.filter((o) => !o.signal && !ind.styles?.[o.key]?.hidden && Array.isArray(res[o.key]) && (!(def.overlay || o.overlay || def.outputs.some((x) => x.overlay)) || res[o.key].some(Number.isFinite)));
  }

  // How far past the last candle the indicators draw, in bars.
  indicatorsAhead() {
    let far = 0;
    for (const ind of this.cfg.indicators)
      if (!this.indicatorOff(ind)) far = Math.max(far, barsAhead(this.indResults?.[ind.uid]?.drawings, this.shown.length));
    return far;
  }

  // What an indicator puts on the chart apart from its values: which lines, a tint, fills.
  // While every indicator's shape stays the same, live ticks update the lines in place.
  indShape(ind, def, res) {
    if (this.indicatorOff(ind)) return `${ind.uid}:off`;
    const bg = Array.isArray(res.bgColors) && res.bgColors.some((c) => typeof c === "string" && c) ? "b" : "";
    const fills = `${Array.isArray(res.priceBgColors) && res.priceBgColors.some((c) => typeof c === "string" && c) ? "p" : ""}${res.drawings ? "d" : ""}${Array.isArray(res.fills) ? res.fills.length : 0}`;
    return `${ind.uid}:${this.indOuts(def, ind, res).map((o) => o.key).join(",")}:${bg}${fills}${Array.isArray(res.vlines) ? "v" : ""}:${ind.params?.source || ""}`;
  }

  // The old settings box saved every colour on Apply, so a saved colour equal to the output's
  // default isn't a real choice and mustn't override the script's own per-level colours.
  userColor(ind, out) {
    const saved = ind.colors?.[out.key];
    return saved && String(saved).toLowerCase() !== String(out.color).toLowerCase() ? saved : null;
  }

  // One output's points for its series.
  outData(ind, out, res, timeAt, n) {
    const vals = res[out.key];
    if (out.kind === "histogram") return histData(vals, res.colors, timeAt, n);
    // breaks: one list for every line, or { outputKey: [...] } when each line breaks on its own
    const brk = Array.isArray(res.breaks) ? res.breaks : res.breaks?.[out.key];
    return lineData(vals, brk, timeAt, n, this.userColor(ind, out) ? undefined : res.lineColors?.[out.key]);
  }

  // Information boxes from indicators (Pine's table.new and table.cell), each pinned to a corner
  // or edge of its indicator's pane. A cell is text, or { text, color, bg }.
  renderTables(tables) {
    const colour = (c) => (typeof c === "string" && /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\))$/i.test(c.trim()) ? c.trim() : "");
    const cell = (c) => {
      const o = c && typeof c === "object" ? c : { text: c };
      const style = (colour(o.color) ? `color:${colour(o.color)};` : "") + (colour(o.bg) ? `background:${colour(o.bg)};` : "");
      return `<td${style ? ` style="${style}"` : ""}>${esc(String(o.text ?? ""))}</td>`;
    };
    const byPane = new Map();
    for (const t of tables) {
      if (!byPane.has(t.pane)) byPane.set(t.pane, new Map());
      const slots = byPane.get(t.pane), pos = String(t.position || "top_right");
      if (!slots.has(pos)) slots.set(pos, []);
      slots.get(pos).push(`<table>${t.rows.map((r) => `<tr>${r.map(cell).join("")}</tr>`).join("")}</table>`);
    }
    this.tablesEl.innerHTML = [...byPane]
      .map(([pane, slots]) => `<div class="ind-table-pane" data-pane="${pane}">${[...slots].map(([pos, html]) => `<div class="slot ${esc(pos)}">${html.join("")}</div>`).join("")}</div>`)
      .join("");
    this.tablePanes = [...byPane.keys()];
    // Keep the boxes over their panes when the chart, a pane or the price scale changes size.
    this.tableObserver?.disconnect();
    if (!this.tablePanes.length) return;
    this.tableObserver ||= new ResizeObserver(() => this.placeTables());
    for (const p of this.chart.panes()) {
      const el = p.getHTMLElement();
      if (el) this.tableObserver.observe(el);
    }
    this.tableObserver.observe(this.chartEl);
    requestAnimationFrame(() => this.placeTables());
  }

  // Lines each table box up with its pane's plotting area (not the price or time scale).
  placeTables() {
    if (!this.tablePanes?.length) return;
    const base = this.el.getBoundingClientRect();
    const panes = this.chart.panes();
    const right = this.chart.priceScale("right").width();
    const left = this.chart.priceScale("left").width();
    for (const box of this.tablesEl.querySelectorAll(".ind-table-pane")) {
      const r = panes[+box.dataset.pane]?.getHTMLElement()?.getBoundingClientRect();
      box.style.display = r ? "" : "none";
      if (!r) continue;
      Object.assign(box.style, {
        left: `${r.left - base.left + left}px`,
        top: `${r.top - base.top}px`,
        width: `${Math.max(0, r.width - left - right)}px`,
        height: `${r.height}px`,
      });
    }
  }

  // Hidden by the eye button, or by the Visibility tab for this chart's timeframe unit.
  indicatorOff(ind) {
    return !!ind.hidden || (Array.isArray(ind.visibleOn) && !ind.visibleOn.includes(parseTf(this.cfg.tf).unit));
  }

  // "14 on RSI 14 (1D)": the numeric inputs, what it's built on, and its timeframe.
  indicatorParamsLabel(ind) {
    const def = BY_ID[ind.id];
    if (!def) return "";
    const nums = (def.inputs || [])
      // colours and inputs marked legend: false stay out of the legend text
      .filter((x) => x.type !== "source" && x.type !== "color" && x.type !== "bool" && x.type !== "text" && x.legend !== false)
      .map((x) => {
        const v = ind.params?.[x.key] ?? x.default;
        if (x.type !== "time") return v;
        return v ? new Date(v * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : x.key === "to" ? "latest" : "pick a bar";
      })
      .join(" ");
    const src = String(ind.params?.source || "");
    let on = "";
    if (src.startsWith("ind:")) {
      const parent = this.cfg.indicators.find((x) => x.uid === src.split(":")[1]);
      const pd = parent && BY_ID[parent.id];
      on = pd ? ` on ${(/\(([^)]+)\)$/.exec(pd.name)?.[1].split(" / ")[0] || pd.name)} ${this.indicatorParamsLabel(parent)}` : " on (missing)";
    }
    return `${nums}${on}${ind.tf && ind.tf !== this.cfg.tf ? ` (${ind.tf})` : ""}`;
  }

  // ---------- legend ----------
  onCrosshair(p) {
    if (this.app.tool !== "cursor" && this.drawings.temp && p.point) {
      const pts = this.drawings.temp.points;
      const pt = this.adjustPoint(this.pointAt(p), pts.at(-2), this.mods);
      if (pt) {
        pts[pts.length - 1] = pt;
        this.drawings.update();
      }
    }
    const i =
      p.logical != null && p.point
        ? Math.max(0, Math.min(this.shown.length - 1, Math.round(p.logical)))
        : null;
    this.updateLegend(i);
    if (this.app.settings.syncCrosshair && p.time && p.point)
      this.app.syncCrosshair(this, p);
  }

  updateLegend(index = null) {
    // A finger on the legend keeps its buttons alive: a touch is delivered to the exact button it
    // started on, so rebuilding it every tick would lose the tap. Redraw when the finger lifts.
    if (this.legendHold) {
      this.legendDirty = true;
      this.legendIdx = index;
      return;
    }
    this.legendDirty = false;
    const n = this.shown.length;
    const i = index ?? n - 1;
    const b = this.shown[i],
      prev = this.shown[i - 1];
    const chg = b && prev ? ((b.close - prev.close) / prev.close) * 100 : null;
    const cls = chg == null ? "" : chg >= 0 ? "up" : "down";
    const name = `${ticker(this.cfg.symbol)} · ${this.cfg.tf} · ${this.provider || exchange(this.cfg.symbol)}`;
    const nInd = this.cfg.indicators.length;
    const folded = !!this.cfg.legendFolded;
    // the indicator list opens and closes from this pill, first in the row so it is never cut off
    let html = `<div class="row">${nInd ? `<button class="fold${folded ? " folded" : ""}" data-act="fold" aria-expanded="${!folded}" title="${folded ? "Show" : "Hide"} the indicator list">${folded ? "▸" : "▾"} ${nInd}</button>` : ""}<span class="title" data-act="symbol">${esc(name)}</span>`;
    if (b)
      html += `<span class="ohlc ${cls}"><span><b>O</b>${fmtPrice(b.open)}</span><span><b>H</b>${fmtPrice(b.high)}</span><span><b>L</b>${fmtPrice(b.low)}</span><span><b>C</b>${fmtPrice(b.close)}</span><span>${fmtPct(chg)}</span></span>`;
    html += "</div>";
    if (this.el.classList.contains("has-qb")) html += '<div class="qb-gap"></div>'; // room for the Buy/Sell card
    for (const sym of this.cfg.compare) {
      html += `<div class="row ind" data-compare="${esc(sym)}"><span class="name">${esc(ticker(sym))} (compare)</span><span class="acts"><button data-act="rmcompare" title="Remove">${ICON.x}</button></span></div>`;
    }
    for (const ind of this.cfg.legendFolded ? [] : this.cfg.indicators) {
      const def = BY_ID[ind.id];
      if (!def) continue;
      const res = this.indResults[ind.uid] || {};
      const params = ind.display?.legendInputs === false ? "" : this.indicatorParamsLabel(ind);
      const prec = ind.display?.precision;
      const fmt = Number.isInteger(prec) && prec >= 0 && prec <= 8 ? (v) => v.toFixed(prec) : fmtPrice;
      const vals = res.error
        ? `<span class="down">${esc(res.error)}</span>`
        : res.pending
          ? '<span class="muted">loading…</span>'
          : ind.display?.legendValues === false
            ? ""
            : def.outputs
            .map((o) => {
              const v = o.signal || ind.styles?.[o.key]?.hidden ? NaN : res[o.key]?.[i];
              return Number.isFinite(v)
                ? `<span style="color:${ind.colors?.[o.key] || o.color}">${fmt(v)}</span>`
                : "";
            })
            .join(" ") + (res.from ? ` <span class="muted">${esc(res.from)}</span>` : "");
      const short =
        /\(([^)]+)\)$/.exec(def.name)?.[1].split(" / ")[0] || def.name;
      html += `<div class="row ind" data-uid="${ind.uid}" style="${this.indicatorOff(ind) ? "opacity:.45" : ""}"><span class="name">${esc(short)} ${esc(params)}</span><span class="vals">${vals}</span><span class="acts"><button data-act="settings" title="Settings">${ICON.gear}</button><button data-act="hide" title="Show/hide">${ICON.eye}</button><button data-act="remove" title="Remove">${ICON.x}</button></span></div>`;
    }
    for (const note of this.notes || [])
      html += `<div class="row note">${esc(note)}</div>`;
    this.legendEl.innerHTML = html;
    // The legend is rebuilt on every price tick, which can swap a button out between mouse-down and
    // mouse-up and swallow the click. So act on release (pointerup); keyboard presses still arrive as clicks.
    const run = (e) => {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === "symbol") return void setTimeout(() => this.app.openSymbolSearch(), 80); // same reason as settings, below
      if (act === "fold") {
        this.cfg.legendFolded = !this.cfg.legendFolded;
        this.app.persist();
        return this.updateLegend(index);
      }
      if (act === "rmcompare") {
        this.cfg.compare = this.cfg.compare.filter(
          (s) => s !== btn.closest("[data-compare]").dataset.compare,
        );
        this.app.persist();
        return this.load({ keepView: true });
      }
      const uid = btn.closest("[data-uid]")?.dataset.uid;
      const ind = this.cfg.indicators.find((x) => x.uid === uid);
      if (!ind) return;
      if (act === "remove") this.removeIndicator(uid);
      if (act === "hide") {
        ind.hidden = !ind.hidden;
        this.render(false);
        this.app.persist();
      }
      // A tap sends its click just after this; opening at once would put the window under the finger
      // and that click would tick or press whatever is there.
      if (act === "settings") setTimeout(() => this.app.openIndicatorSettings(this, ind), 80);
    };
    this.legendEl.onpointerdown = () => {
      this.legendHold = true;
      clearTimeout(this.legendHoldTimer);
      this.legendHoldTimer = setTimeout(() => this.releaseLegend(), 2500); // never stay frozen
    };
    this.legendEl.onpointerup = (e) => {
      this.legendHold = false;
      if (e.button === 0) run(e);
      this.releaseLegend();
    };
    this.legendEl.onpointercancel = () => this.releaseLegend();
    this.legendEl.onclick = (e) => {
      if (e.detail === 0) run(e);
    };
  }

  releaseLegend() {
    clearTimeout(this.legendHoldTimer);
    this.legendHold = false;
    if (this.legendDirty) this.updateLegend(this.legendIdx);
  }

  // ---------- indicators ----------
  addIndicator(id, params = {}) {
    const uid = newUid();
    const tf = BY_ID[id]?.timeframe; // a script can start on its own timeframe
    this.cfg.indicators.push({ uid, id, params, ...(tf ? { tf } : {}) });
    this.render(false);
    this.app.persist();
    return uid;
  }
  removeIndicator(uid) {
    this.cfg.indicators = this.cfg.indicators.filter((x) => x.uid !== uid);
    this.render(false);
    this.app.persist();
  }

  // ---------- drawing tools ----------
  pointAt(p) {
    if (p.paneIndex) return null; // drawings live on the price pane only
    if (!p.point || p.logical == null) return null;
    const logical =
      this.chart.timeScale().coordinateToLogical(p.point.x) ?? p.logical;
    const price = this.main.coordinateToPrice(p.point.y);
    const time = this.timeOfLogical(logical);
    return price == null || time == null ? null : { time, price };
  }

  onClick(p) {
    const tool = this.app.tool;
    if (tool === "anchor-pick") {
      const pick = this.app.pendingAnchor;
      const ind = pick?.pane === this && this.cfg.indicators.find((x) => x.uid === pick.uid);
      const pt = this.pointAt(p);
      if (!ind || !pt) return;
      // Snap to the raw bar under the click (works on Renko/Heikin Ashi too).
      let i = this.bars.findIndex((b) => b.time > pt.time) - 1;
      if (i < 0) i = this.bars.length - 1;
      ind.params = { ...ind.params, [pick.key]: this.bars[i].time };
      this.app.pendingAnchor = null;
      this.app.setTool("cursor");
      this.render(false);
      this.app.persist();
      this.app.toast("Anchored.");
      return;
    }
    if (tool === "replay-pick") {
      const pt = this.pointAt(p);
      if (!pt) return;
      // map the clicked time back to the raw bars (works for Renko/Heikin Ashi too)
      let i = this.bars.findIndex((b) => b.time > pt.time) - 1;
      if (i < 0) i = this.bars.length - 1;
      this.app.setTool("cursor");
      this.startReplay(Math.max(1, i));
      return;
    }
    if (tool === "cursor") {
      if (!p.point) return;
      this.drawings.selected = this.drawings.hitTest(p.point.x, p.point.y, matchMedia("(pointer: coarse)").matches ? 20 : 7);
      this.drawings.update();
      return;
    }
    if (!this.drawReady) return void this.app.toast("Wait for the chart to load.");
    const def = TOOL_BY_ID[tool];
    const d = this.drawings;
    const pt = this.adjustPoint(this.pointAt(p), d.temp?.points.at(-2), p.mods);
    if (!def || !pt) return;
    if (!d.temp) {
      d.temp = { id: newUid(), type: tool, points: [pt], math: this.app.settings.drawMath === "chart" ? "chart" : this.chartMath, ...defaultsFor(this.app, tool) };
      if (def.points > 1) d.temp.points.push({ ...pt });
    } else {
      d.temp.points[d.temp.points.length - 1] = pt;
      if (d.temp.points.length < def.points) d.temp.points.push({ ...pt });
      else d.temp.done = true;
    }
    if (def.points === 1) d.temp.done = true;
    if (d.temp.done) {
      const item = d.temp;
      delete item.done;
      d.temp = null;
      if (item.type === "text") {
        const text = prompt("Note text:", "");
        if (!text) {
          d.update();
          this.app.setTool("cursor");
          return;
        }
        item.text = text;
      }
      d.items.push(item);
      d.selected = item;
      this.saveDrawings();
      if (!this.app.settings.stayInDrawMode) this.app.setTool("cursor");
    }
    d.update();
  }

  // Shift locks the line to 45° steps from `anchor`; the magnet (or Ctrl, Cmd on Mac) snaps to
  // a candle's open, high, low or close. "weak" only snaps when the pointer is already close.
  adjustPoint(pt, anchor, mods) {
    if (!pt) return pt;
    mods ||= {};
    let { time, price } = pt;
    if (mods.shiftKey && anchor) {
      const a = { x: this.timeToX(anchor.time), y: this.main.priceToCoordinate(anchor.price) };
      const b = { x: this.timeToX(time), y: this.main.priceToCoordinate(price) };
      if (a.x != null && a.y != null && b.x != null && b.y != null) {
        const c = constrain45(a, b);
        const t = this.timeOfLogical(this.chart.timeScale().coordinateToLogical(c.x));
        const pr = this.main.coordinateToPrice(c.y);
        if (t != null) time = c.axis === "v" ? anchor.time : t;
        if (pr != null) price = c.axis === "h" ? anchor.price : pr;
      }
    }
    const magnet = mods.ctrlKey || mods.metaKey ? "strong" : this.app.settings.magnet;
    if (magnet === "weak" || magnet === "strong") {
      const i = Math.round(this.logicalOf(time));
      const bar = this.shown[i]; // none past the last candle: nothing to snap to there
      if (bar?.high != null) {
        const snapped = snapToOHLC(bar, price);
        const close = Math.abs(this.main.priceToCoordinate(snapped) - this.main.priceToCoordinate(price)) <= 24;
        if (magnet === "strong" || close) {
          time = bar.time;
          price = snapped;
        }
      }
    }
    return { ...pt, time, price };
  }

  // Cursor tool: drag a drawing to move it, or drag one of its points to resize it.
  // A finger moves a selected drawing only by a point, or after resting on it for a moment:
  // a swipe that merely starts on a drawing scrolls the chart.
  startDrag(e) {
    const touch = e.type === "touchstart";
    if (this.app.tool !== "cursor" || !this.drawReady || (!touch && e.button !== 0)) return;
    const at = (ev) => (touch ? ev.touches[0] : ev);
    const r = this.chartEl.getBoundingClientRect();
    const x0 = at(e).clientX - r.left,
      y0 = at(e).clientY - r.top;
    if (y0 > this.chart.panes()[0].getHeight()) return;
    const d = this.drawings;
    const near = touch ? 22 : 8; // a finger is less exact than a mouse
    const handle = d.selected ? d.handleAt(d.selected, x0, y0, near) : -1;
    const item = handle >= 0 ? d.selected : d.hitTest(x0, y0, near);
    if (!item || item.locked || (touch && item !== d.selected)) return; // tap it first
    const start = () => this.drag(e, item, handle, x0, y0);
    if (!touch || handle >= 0) {
      e.stopPropagation(); // keeps the chart from panning while the drawing moves
      e.preventDefault();
      return void start();
    }
    const stop = () => {
      clearTimeout(timer);
      window.removeEventListener("touchmove", moved, true);
      window.removeEventListener("touchend", stop, true);
      window.removeEventListener("touchcancel", stop, true);
    };
    const moved = (ev) => {
      const t = ev.touches[0];
      if (ev.touches.length > 1 || Math.hypot(t.clientX - r.left - x0, t.clientY - r.top - y0) > 8) stop();
    };
    const timer = setTimeout(() => {
      stop();
      this.chart.applyOptions({ handleScroll: false, handleScale: false });
      navigator.vibrate?.(15);
      start();
    }, 250);
    window.addEventListener("touchmove", moved, true);
    window.addEventListener("touchend", stop, true);
    window.addEventListener("touchcancel", stop, true);
  }

  drag(e, item, handle, x0, y0) {
    const touch = e.type === "touchstart";
    const at = (ev) => (touch ? ev.touches[0] : ev);
    const r = this.chartEl.getBoundingClientRect();
    const d = this.drawings;
    d.selected = item;
    d.update();
    const orig = item.points.map((p) => ({ ...p }));
    const ts = this.chart.timeScale();
    // a point moves by as far as the pointer does, so it doesn't jump to under the finger
    const grab = handle >= 0 ? { x: d.x(orig[handle].time) - x0, y: d.y(orig[handle].price) - y0 } : null;
    const move = (ev) => {
      if (touch) ev.preventDefault();
      const x = at(ev).clientX - r.left + (grab?.x || 0),
        y = at(ev).clientY - r.top + (grab?.y || 0);
      if (handle >= 0) {
        const pt = this.pointAt({ point: { x, y }, logical: ts.coordinateToLogical(x) });
        const anchor = orig[handle === 0 ? 1 : 0];
        if (pt) item.points[handle] = this.adjustPoint(pt, anchor, ev);
      } else {
        // by whole bars, so each point keeps its place within a bar
        const bars = ts.coordinateToLogical(x) - ts.coordinateToLogical(x0);
        item.points = orig.map((p) => {
          const time = bars ? Math.round(this.timeOfLogical(this.logicalOf(p.time) + bars)) : p.time;
          const price = this.main.coordinateToPrice(this.main.priceToCoordinate(p.price) + y - y0);
          return time == null || price == null ? p : { ...p, time, price };
        });
      }
      d.update();
    };
    const [moves, ends] = touch ? ["touchmove", ["touchend", "touchcancel"]] : ["mousemove", ["mouseup"]];
    const up = () => {
      window.removeEventListener(moves, move);
      for (const t of ends) window.removeEventListener(t, up);
      if (touch) this.chart.applyOptions({ handleScroll: true, handleScale: true });
      if (item.points.some((p, i) => p.time !== orig[i].time || p.price !== orig[i].price)) this.saveDrawings();
    };
    window.addEventListener(moves, move, { passive: false });
    for (const t of ends) window.addEventListener(t, up);
  }

  toggleLock() {
    const d = this.drawings;
    if (!d.selected) return;
    d.selected.locked = !d.selected.locked;
    d.update();
    this.saveDrawings();
  }

  duplicateDrawing() {
    const d = this.drawings;
    if (!d.selected) return;
    const copy = { ...structuredClone(d.selected), id: newUid(), locked: false };
    // a little below the original, so both can be seen
    copy.points = copy.points.map((p) => ({ ...p, price: this.main.coordinateToPrice(this.main.priceToCoordinate(p.price) + 30) ?? p.price }));
    d.items.push(copy);
    d.selected = copy;
    d.update();
    this.saveDrawings();
  }

  openDrawingAt(clientX, clientY, near) {
    if (this.app.tool !== "cursor" || !this.drawReady) return;
    const r = this.chartEl.getBoundingClientRect();
    const x = clientX - r.left,
      y = clientY - r.top;
    if (x > this.chart.timeScale().width() || y > this.chart.panes()[0].getHeight()) return;
    const hit = this.drawings.hitTest(x, y, near);
    if (!hit) return;
    this.drawings.selected = hit;
    this.drawings.update();
    openSettings(this);
  }

  bringToFront() {
    const d = this.drawings;
    if (!d.selected) return;
    // saved as a new entry at the end of the list, which is drawn last
    const id = d.selected.id;
    const item = { ...d.selected, id: newUid() };
    d.items = [...d.items.filter((x) => x.id !== id), item];
    d.selected = item;
    this.saveDrawings();
  }

  deleteSelectedDrawing() {
    const d = this.drawings;
    if (!d.selected) return false;
    if (d.selected.locked) {
      this.app.toast("Unlock this drawing first.");
      return true;
    }
    d.items = d.items.filter((x) => x !== d.selected);
    d.selected = null;
    d.update();
    this.saveDrawings();
    return true;
  }

  clearDrawings() {
    this.drawings.items = this.drawings.items.filter((x) => x.locked);
    this.drawings.selected = null;
    this.drawings.temp = null;
    this.drawings.update();
    this.saveDrawings();
  }

  setInteractive(on) {
    setAim(this, on ? "cursor" : this.app.tool);
    this.chart.applyOptions({ handleScroll: on, handleScale: on });
    if (on && this.drawings.temp) {
      this.drawings.temp = null;
      this.drawings.update();
    }
  }

  // ---------- live updates ----------
  startLive() {
    this.stopLive();
    if (this.replay || !this.bars.length) return;
    const ex = exchange(this.cfg.symbol);
    const wsTf = BINANCE_WS_TF[this.cfg.tf];
    if (ex === "BINANCE" && this.provider === "Binance" && wsTf)
      this.openSocket(ticker(this.cfg.symbol).toLowerCase(), wsTf, 0);
    else if (ex === "BINANCE" && this.provider === "Binance futures" && wsTf && wsTf !== "1s")
      this.openSocket(ticker(this.cfg.symbol).toLowerCase().replace(/\.p$/, ""), wsTf, 0, ["wss://fstream.binance.com/ws/"]);
    else this.poll();
  }

  openSocket(sym, interval, hostIdx, hosts = [
    "wss://stream.binance.com:9443/ws/",
    "wss://data-stream.binance.vision/ws/",
  ]) {
    if (hostIdx >= hosts.length) return this.poll();
    let opened = false;
    const ws = new WebSocket(`${hosts[hostIdx]}${sym}@kline_${interval}`);
    this.ws = ws;
    ws.onopen = () => {
      opened = true;
      this.app.setStatus("ok");
    };
    ws.onmessage = (m) => {
      const k = JSON.parse(m.data).k;
      if (k)
        this.merge([
          {
            time: k.t / 1000,
            open: +k.o,
            high: +k.h,
            low: +k.l,
            close: +k.c,
            volume: +k.v,
          },
        ]);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (!opened) this.openSocket(sym, interval, hostIdx + 1, hosts);
      else this.liveTimer = setTimeout(() => this.startLive(), 3000);
    };
  }

  poll() {
    const kind = ALL_DAY.includes(
      exchange(this.cfg.symbol),
    )
      ? 3000
      : 10000;
    const tick = async () => {
      try {
        const r = await api.candles(this.cfg.symbol, this.cfg.tf, 5);
        this.merge(r.candles);
      } catch {
        /* keep trying */
      }
      this.liveTimer = setTimeout(tick, kind);
    };
    this.liveTimer = setTimeout(tick, kind);
  }

  stopLive() {
    clearTimeout(this.liveTimer);
    this.liveTimer = null;
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      ws.close();
    }
  }

  merge(newBars) {
    if (!this.bars.length || this.replay) return;
    let changed = false;
    for (const b of newBars) {
      const last = this.bars.at(-1);
      if (b.time === last.time) {
        this.bars[this.bars.length - 1] = b;
        changed = true;
      } else if (b.time > last.time) {
        this.bars.push(b);
        changed = true;
      }
    }
    if (!changed) return;
    const last = this.bars.at(-1);
    this.app.onPrice(this.cfg.symbol, last.close);
    const simple = [
      "candles",
      "hollow",
      "bars",
      "line",
      "linemarkers",
      "step",
      "area",
      "baseline",
      "columns",
    ].includes(this.cfg.type);
    if (simple) {
      this.shown = this.bars;
      if (this.times.at(-1) !== this.toChart(last.time))
        this.times.push(this.toChart(last.time));
      this.main.update(this.pointFor(last));
      this.volume?.update(this.volPoint(last));
      this.queueClock();
    }
    const now = Date.now();
    if (now - (this.mtfCheckedAt || 0) > 60000) {
      this.mtfCheckedAt = now;
      for (const [tf, h] of Object.entries(this.mtf || {})) if (now - h.at > 60000) this.loadMtf(tf);
      if (this.futures && this.cfg.indicators.some((x) => BY_ID[x.id]?.futures)) this.loadFutures();
    }
    const due = Object.keys(this.frames || {}).filter((tf) => !this.frames[tf].busy && now >= this.frames[tf].due);
    if (due.length) {
      const used = new Set(this.cfg.indicators.filter((x) => !this.indicatorOff(x)).flatMap((x) => framesOf(x.id, x.params)));
      const tfs = due.filter((tf) => used.has(tf));
      if (tfs.length) this.loadFrames(tfs);
    }
    if (!simple || now - (this.lastFull || 0) > 1500) {
      this.lastFull = now;
      if (simple) {
        this.refreshIndicators();
        this.updateLegend();
      } else this.render(false, true);
    }
  }

  // ---------- bar replay ----------
  startReplay(index) {
    this.stopLive();
    this.replay = {
      index: Math.max(1, Math.min(index, this.bars.length - 1)),
      playing: false,
      speed: 2,
    };
    let bar = this.el.querySelector(".replay-bar");
    if (!bar) {
      bar = document.createElement("div");
      bar.className = "replay-bar";
      bar.innerHTML = `<span class="hint">Replay</span>
        <button data-r="back" title="Step back">&#9664;&#9664;</button>
        <button data-r="play" title="Play / pause">&#9654;</button>
        <button data-r="fwd" title="Step forward">&#9654;&#9654;</button>
        <select data-r="speed" title="Speed"><option value="0.5">0.5x</option><option value="1">1x</option><option value="2" selected>2x</option><option value="5">5x</option><option value="10">10x</option></select>
        <button data-r="pick" title="Pick a new start bar">Jump to…</button>
        ${this.app.panes.length > 1 ? `<label class="hint" title="Replay every chart in the layout to the same moment"><input type="checkbox" data-r="sync" ${this.app.settings.syncReplay ? "checked" : ""}> All charts</label>` : ""}
        <button data-r="exit" title="Back to live">Exit</button>`;
      this.el.appendChild(bar);
      bar.addEventListener("click", (e) => {
        const r = e.target.closest("[data-r]")?.dataset.r;
        if (r === "back") this.replayStep(-1);
        if (r === "fwd") this.replayStep(1);
        if (r === "play") this.toggleReplay();
        if (r === "pick") this.app.setTool("replay-pick");
        if (r === "exit") this.stopReplay();
      });
      const sync = bar.querySelector('[data-r="sync"]');
      if (sync)
        sync.onchange = (e) => {
          this.app.settings.syncReplay = e.target.checked;
          this.app.persist();
          if (e.target.checked) this.app.onReplayStart?.(this);
          else this.app.onReplayStop?.(this, { keepSelf: true });
        };
      bar.querySelector('[data-r="speed"]').onchange = (e) => {
        this.replay.speed = Number(e.target.value);
        if (this.replay.playing) {
          this.toggleReplay();
          this.toggleReplay();
        }
      };
    }
    this.render(false);
    this.app.onReplayStart?.(this);
  }

  // Follow another chart's replay: show only the bars that had finished by `endTime`.
  replayTo(endTime) {
    const sec = parseTf(this.cfg.tf).seconds;
    let i = this.bars.length - 1;
    while (i > 0 && this.bars[i].time + sec > endTime) i--;
    if (!this.replay) {
      this.stopLive();
      this.replay = { index: i, playing: false, speed: 2, follower: true };
      this.el.querySelector(".replay-bar")?.remove();
      const tag = document.createElement("div");
      tag.className = "replay-bar follower";
      tag.innerHTML = '<span class="hint">Synced replay</span>';
      this.el.appendChild(tag);
      this.render(false);
      return;
    }
    this.replay.index = i;
    this.render(false, true);
  }

  replayStep(dir) {
    if (!this.replay) return;
    const next = this.replay.index + dir;
    if (next < 1 || next >= this.bars.length) {
      if (this.replay.playing) this.toggleReplay();
      return;
    }
    this.replay.index = next;
    this.render(false, true);
    this.app.onReplayBar?.(this, this.bars[next]);
  }

  toggleReplay() {
    if (!this.replay) return;
    this.replay.playing = !this.replay.playing;
    clearInterval(this.replayTimer);
    if (this.replay.playing)
      this.replayTimer = setInterval(
        () => this.replayStep(1),
        1000 / this.replay.speed,
      );
    const btn = this.el.querySelector('[data-r="play"]');
    if (btn)
      btn.innerHTML = this.replay.playing ? "&#10074;&#10074;" : "&#9654;";
  }

  stopReplay() {
    clearInterval(this.replayTimer);
    const wasFollower = this.replay?.follower;
    this.replay = null;
    this.el.querySelector(".replay-bar")?.remove();
    this.render(true);
    this.startLive();
    if (!wasFollower) this.app.onReplayStop?.(this);
  }

  // ---------- export ----------
  screenshot() {
    const canvas = this.chart.takeScreenshot(true);
    const ctx = canvas.getContext("2d");
    ctx.font = "600 14px -apple-system, Segoe UI, Roboto, sans-serif";
    ctx.fillStyle = css("--text");
    ctx.fillText(`${ticker(this.cfg.symbol)} · ${this.cfg.tf}`, 12, 22);
    return canvas;
  }

  destroy() {
    this.stopLive();
    clearInterval(this.replayTimer);
    clearInterval(this.clockTimer);
    this.tableObserver?.disconnect();
    this.chart.remove();
  }
}
