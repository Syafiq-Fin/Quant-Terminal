// Fractal Model [Pro+], the open-source Pine Script v6 version by Canto Lab, MIT licence,
// Copyright (c) 2026 cantolab (full text in NOTICE). Converted to a Quant Terminal indicator.
// The model concept was popularised by TTrades and toodegrees. This is not their indicator.
//
// C2 is a higher-timeframe candle that sweeps the one before it and closes back inside. The next
// two candles are C3 and C4. CISD is the change in state of delivery, on the chart's own candles.
//
// What is different from the original:
// - Black defaults follow the theme's text colour, so they can be seen on a dark chart.
// - The two alert switches are gone: pick a signal output in the terminal's own alerts instead.
// - The dashboard starts at the bottom left, so it does not cover the price readout on a phone.
// - Higher-timeframe candles are built from the chart's candles.
// - The EQ line still extends when the T-Spot box is switched off.

const TFS = ["1m", "3m", "5m", "15m", "30m", "1h", "4h", "1D", "1W", "1M"];
const MODELS = { "1m-15m": ["1m", "15m"], "3m-30m": ["3m", "30m"], "5m-1H": ["5m", "1h"], "15m-4H": ["15m", "4h"], "1H-1D": ["1h", "1D"], "4H-1W": ["4h", "1W"], "1D-1W": ["1D", "1W"] };
const AUTO = { "1m": "15m", "3m": "30m", "5m": "1h", "15m": "4h", "1h": "1D", "4h": "1W", "1D": "1M" };
const SECONDS = { "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800, "1h": 3600, "2h": 7200, "4h": 14400, "1D": 86400, "1W": 604800, "1M": 2592000 };
const STYLES = ["Solid", "Dashed", "Dotted"];
const SIZES = ["Tiny", "Small", "Normal", "Large", "Huge"];
const GREEN = "#4caf50", BLUE = "#2962ff", GRAY = "#787b86", RED = "#ff5252", ORANGE = "#ff9800";

const rgba = (hex, alpha) => {
  const n = parseInt(String(hex).slice(1, 7), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
};
const ink = (hex) => (["#000000", "#1a1a1a"].includes(String(hex).toLowerCase()) ? "text" : hex);
const look = (s) => String(s).toLowerCase();

const bool = (key, label, d, group, extra = {}) => ({ key, label, type: "bool", default: d, group, ...extra });
const hue = (key, label, d, group, extra = {}) => ({ key, label, type: "color", default: d, group, legend: false, ...extra });
const pick = (key, label, d, options, group, extra = {}) => ({ key, label, type: "select", default: d, options, group, legend: false, ...extra });
const whole = (key, label, d, group, extra = {}) => ({ key, label, type: "int", default: d, group, legend: false, min: 1, max: 10, ...extra });

const G = "General Settings", C = "HTF Candles", M = "Model Style", D = "Deviations", T = "Dashboard";

export default {
  name: "Fractal Model [Pro+] (Fractal)",
  overlay: true,
  inputs: [
    whole("history", "History", 1, G, { min: 0, max: 40, tooltip: "Past setups to keep on the chart. 0 = unlimited." }),
    pick("bias", "Bias", "Neutral", ["Neutral", "Bullish", "Bearish"], G, { legend: true }),
    pick("model", "Fractal", "Auto", ["Custom", "Auto", ...Object.keys(MODELS)], G, { legend: true }),
    bool("showEarly", "Early CISD", true, G),
    pick("customLtf", "Custom LTF", "5m", TFS, G),
    pick("customHtf", "Custom HTF", "1h", TFS, G, { tooltip: "Used when Fractal is Custom" }),

    whole("candles", "HTF Candles", 4, C),
    bool("hideHtf", "Hide?", false, C),
    whole("offset", "Offset", 0, C, { min: 0, max: 100 }),
    hue("bullBody", "Bull body", GREEN, C, { inline: "body" }),
    hue("bearBody", "Bear body", GRAY, C, { inline: "body" }),
    hue("borderBull", "Bull border", "#000000", C, { inline: "border" }),
    hue("borderBear", "Bear border", "#000000", C, { inline: "border" }),
    hue("wickBull", "Bull wick", "#000000", C, { inline: "wick" }),
    hue("wickBear", "Bear wick", "#000000", C, { inline: "wick" }),
    bool("showOpen", "HTF Open", true, C),
    hue("openColor", "Open colour", "#1a1a1a", C),
    pick("openStyle", "Open style", "Solid", STYLES, C),
    whole("openWidth", "Open width", 1, C),
    bool("showVlines", "O/C Time", true, C),
    hue("vColor", "O/C colour", GRAY, C),
    pick("vStyle", "O/C style", "Solid", STYLES, C),
    whole("vWidth", "O/C width", 1, C),
    bool("showLH", "L/H Lines", false, C),
    hue("lhColor", "L/H colour", "#1a1a1a", C),
    pick("lhStyle", "L/H style", "Solid", STYLES, C),
    whole("lhWidth", "L/H width", 1, C),

    bool("showLabels", "Labels?", true, M),
    pick("labelSize", "Label size", "Small", SIZES, M),
    bool("showSweep", "Candle 1 Sweep", false, M),
    hue("sweepColor", "Sweep colour", "#000000", M),
    pick("sweepStyle", "Sweep style", "Solid", STYLES, M),
    whole("sweepWidth", "Sweep width", 1, M),
    hue("earlyColor", "Early CISD colour", BLUE, M),
    pick("earlyStyle", "Early CISD style", "Dashed", STYLES, M),
    whole("earlyWidth", "Early CISD width", 1, M),
    bool("showBullCisd", "Bullish CISD", true, M),
    hue("bullCisdColor", "Bullish CISD colour", BLUE, M),
    pick("bullCisdStyle", "Bullish CISD style", "Solid", STYLES, M),
    whole("bullCisdWidth", "Bullish CISD width", 1, M),
    bool("showBearCisd", "Bearish CISD", true, M),
    hue("bearCisdColor", "Bearish CISD colour", BLUE, M),
    pick("bearCisdStyle", "Bearish CISD style", "Solid", STYLES, M),
    whole("bearCisdWidth", "Bearish CISD width", 1, M),
    bool("showEq", "Candle Equilibrium", true, M),
    hue("eqColor", "EQ colour", "#000000", M),
    pick("eqStyle", "EQ style", "Dotted", STYLES, M),
    whole("eqWidth", "EQ width", 1, M),
    bool("showTSpot", "T-Spot Box", true, M),
    hue("tBull", "Bullish T-Spot", GREEN, M),
    hue("tBear", "Bearish T-Spot", GRAY, M),

    bool("showDev", "Enable Projections?", false, D),
    { key: "devs", label: "Levels", type: "text", default: "-1,-2,-3", group: D },
    pick("devCalc", "Method", "Wick", ["Wick", "Body"], D),
    hue("devColor", "Colour", "#000000", D),
    pick("devStyle", "Line style", "Solid", STYLES, D),
    whole("devWidth", "Line width", 1, D),

    bool("showDash", "Show Dashboard", true, T),
    pick("dashVert", "Vertical", "Bottom", ["Top", "Middle", "Bottom"], T, { inline: "loc" }),
    pick("dashHorz", "Horizontal", "Left", ["Left", "Center", "Right"], T, { inline: "loc" }),
    hue("dashText", "Text", "#131722", T, { inline: "dash" }),
    hue("dashBg", "Background", "#ffffff", T, { inline: "dash" }),
  ],
  outputs: [
    { key: "bullC2", label: "Bullish C2", color: GREEN, signal: true },
    { key: "bearC2", label: "Bearish C2", color: RED, signal: true },
    { key: "bullEarly", label: "Bullish Early CISD", color: BLUE, signal: true },
    { key: "bearEarly", label: "Bearish Early CISD", color: ORANGE, signal: true },
  ],
  calc(bars, p, ta) {
    const n = bars.length;
    const out = {};
    for (const k of ["bullC2", "bearC2", "bullEarly", "bearEarly"]) out[k] = new Array(n).fill(0);
    if (!n) return { ...out, drawings: { lines: [], boxes: [], labels: [] }, vlines: [], tables: [] };

    // the chart's timeframe, from the smallest gap between candles when it isn't given
    let gap = Infinity;
    for (let i = 1; i < Math.min(n, 60); i++) gap = Math.min(gap, bars[i].time - bars[i - 1].time);
    const curTf = p.chartTf || TFS.reduce((a, b) => (Math.abs(SECONDS[b] - gap) < Math.abs(SECONDS[a] - gap) ? b : a), "1D");
    const curSec = SECONDS[curTf] || (Number.isFinite(gap) ? gap : 86400);

    const ltf = MODELS[p.model]?.[0] || (p.model === "Custom" ? p.customLtf : curTf);
    const htf = MODELS[p.model]?.[1] || (p.model === "Custom" ? p.customHtf : AUTO[curTf] || "1M");
    const valid = p.model === "Auto" ? curTf in AUTO : curSec <= SECONDS[ltf];

    // higher-timeframe candles
    const groupOf = new Array(n);
    const groups = [];
    bars.forEach((b, i) => {
      const key = ta.bucketStart(b.time, htf);
      let g = groups[groups.length - 1];
      if (!g || g.key !== key) groups.push((g = { key, o: b.open, h: b.high, l: b.low, c: b.close }));
      else (g.h = Math.max(g.h, b.high)), (g.l = Math.min(g.l, b.low)), (g.c = b.close);
      groupOf[i] = groups.length - 1;
    });

    const lines = new Set(), boxes = new Set(), labels = new Set(), vlines = [];
    const add = (set, item) => (set.add(item), item);
    const line = (x1, y1, x2, y2, color, style, width) => add(lines, { x1, y1, x2, y2, color: ink(color), style: look(style), width });
    const label = (x, y, text, position, color, extra = {}) => add(labels, { x, y, text, position, color, size: look(p.labelSize), ...extra });
    const drop = (set, item) => item && set.delete(item);

    const early = { true: [], false: [] };
    const dropEarly = (r) => r && (drop(lines, r.ln), drop(labels, r.lbl));
    const drawEarly = (isBull, level, idx, i) => {
      out[isBull ? "bullEarly" : "bearEarly"][i] = 1;
      if (!p.showEarly) return;
      const ln = line(idx, level, i + 3, level, p.earlyColor, p.earlyStyle, p.earlyWidth);
      const lbl = p.showLabels ? label(i + 3, level, isBull ? "+CISD" : "-CISD", "right", p.earlyColor) : null;
      early[isBull].push({ ln, lbl, bar: i });
    };

    const confirmCisd = (s, confirmBar, i) => {
      s.confirmed = true;
      const bull = s.isBull;
      if (bull ? p.showBullCisd : p.showBearCisd) {
        const color = bull ? p.bullCisdColor : p.bearCisdColor;
        s.cisdLine = line(s.cisdIndex, s.cisdLevel, confirmBar + 3, s.cisdLevel, color, bull ? p.bullCisdStyle : p.bearCisdStyle, bull ? p.bullCisdWidth : p.bearCisdWidth);
        if (p.showLabels) s.cisdLabel = label(confirmBar + 3, s.cisdLevel, bull ? "+CISD" : "-CISD", "right", color);
      }
      if (!p.showDev) return;
      // standard deviation projections off the CISD
      const devs = String(p.devs).replace(/ /g, "").split(",").filter((x) => x !== "").map(Number).filter(Number.isFinite);
      const wick = p.devCalc === "Wick";
      let level1 = s.extreme;
      if (!wick)
        for (let j = 0; j <= 50 && j <= i; j++) {
          const b = bars[i - j];
          if ((bull ? b.low : b.high) === s.extreme) {
            level1 = bull ? Math.min(b.open, b.close) : Math.max(b.open, b.close);
            break;
          }
        }
      let left = s.cisdIndex;
      if (left < i && left > 0) {
        const at = bars[left], before = bars[left - 1];
        const better = bull
          ? wick ? before.high > at.high : Math.max(before.open, before.close) > Math.max(at.open, at.close)
          : wick ? before.low < at.low : Math.min(before.open, before.close) < Math.min(at.open, at.close);
        if (better) left -= 1;
      }
      const right = confirmBar + 3;
      const range = bull ? s.cisdLevel - level1 : level1 - s.cisdLevel;
      for (const d of devs) {
        const price = bull ? s.cisdLevel - range * d : s.cisdLevel + range * d;
        s.devLines.push(line(left, price, right, price, p.devColor, p.devStyle, p.devWidth));
        if (p.showLabels) s.devLabels.push(label(right, price, String(d), "right", ink(p.devColor)));
      }
    };
    const deleteDev = (s) => {
      s.devLines.forEach((x) => lines.delete(x));
      s.devLabels.forEach((x) => labels.delete(x));
      s.devLines = [];
      s.devLabels = [];
    };
    const deleteSetup = (s) => {
      drop(labels, s.c2Lbl), drop(lines, s.cisdLine), drop(labels, s.cisdLabel);
      drop(boxes, s.c3Box), drop(lines, s.c3Dash), drop(boxes, s.c4Box), drop(lines, s.c4Dash), drop(labels, s.c4Lbl);
      deleteDev(s);
    };

    // the current higher candle, and the ones before it (newest first)
    const htfCandles = [];
    const state = { prevHigh: NaN, prevLow: NaN, prevHighBar: null, prevLowBar: null, prevPrevHigh: NaN, prevPrevLow: NaN, prevPrevHighBar: null, prevPrevLowBar: null };
    const records = [];
    const hl = [], ll = [];
    let htfOpenBar = null;

    const drawPhase = (isBull, isC4, i) => {
      const b = bars[i];
      const mid = (state.prevHigh + state.prevLow) / 2;
      const top = Math.max(b.open, mid), bot = Math.min(b.open, mid);
      const dashAt = isBull ? bot : top;
      const known = Number.isFinite(mid);
      const box = p.showTSpot && known ? add(boxes, { x1: i, x2: i, y1: top, y2: bot, color: rgba(isBull ? p.tBull : p.tBear, 0.2) }) : null;
      const dash = p.showEq && known ? line(i, dashAt, i, dashAt, p.eqColor, p.eqStyle, p.eqWidth) : null;
      const lbl = isC4 && p.showTSpot && p.showLabels && valid && known ? label(i + 2, isBull ? bot : top, "C4", isBull ? "below" : "above", GRAY) : null;
      return { box, dash, lbl, top, bot };
    };

    const processC2 = (trigger, isBull, c, i, existing) => {
      if (!trigger) {
        if (!c.changed || !existing || existing.dead) return existing;
        const s = existing;
        if (s.phase === 1) {
          if (s.c3Box) s.c3Box.x2 = i;
          if (s.c3Dash) s.c3Dash.x2 = i;
          const ph = drawPhase(s.isBull, true, i);
          Object.assign(s, { c4Box: ph.box, c4Dash: ph.dash, c4Lbl: ph.lbl, c4Top: ph.top, c4Bottom: ph.bot, phase: 2, c4Invalid: false });
        } else if (s.phase === 2) {
          if (s.c4Box) s.c4Box.x2 = i;
          if (s.c4Dash) s.c4Dash.x2 = i;
          s.phase = 0;
        }
        return s;
      }
      out[isBull ? "bullC2" : "bearC2"][i] = 1;
      const known = Number.isFinite(c.extreme);
      const c2Lbl = valid && p.showLabels && known ? label(c.extremeBar, c.extreme, "C2", isBull ? "below" : "above", GRAY) : null;
      if (p.showSweep && Number.isFinite(c.sweepPrice)) line(c.sweepBar, c.sweepPrice, i, c.sweepPrice, p.sweepColor, p.sweepStyle, p.sweepWidth);
      const s = { isBull, extreme: c.extreme, phase: 1, dead: false, c2Lbl, cisdLevel: c.level, cisdIndex: c.index, confirmed: false, devLines: [], devLabels: [], bar: i };
      const ph = drawPhase(isBull, false, i);
      s.c3Box = ph.box;
      s.c3Dash = ph.dash;
      if (c.reclaimed && c.level !== null && c.index !== null && c.reclaimBar !== null) confirmCisd(s, c.reclaimBar, i);
      records.push(s);
      while (p.history > 0 && records.length > p.history) deleteSetup(records.shift());
      const first = records[0]?.bar;
      for (const list of [early[true], early[false]]) while (list.length && list[0].bar < first) dropEarly(list.shift());
      return s;
    };

    const follow = (s, i) => {
      if (!s || s.dead) return;
      const b = bars[i];
      if (s.phase !== 0) {
        const box = s.phase === 1 ? s.c3Box : s.c4Box, dash = s.phase === 1 ? s.c3Dash : s.c4Dash;
        if (box) box.x2 = i;
        if (dash) dash.x2 = i;
        if (s.isBull ? b.low < s.extreme : b.high > s.extreme) {
          if (s.c2Lbl) Object.assign(s.c2Lbl, { text: "XC2", color: s.phase === 2 ? ORANGE : RED });
          drop(boxes, s.c3Box), drop(lines, s.c3Dash), drop(boxes, s.c4Box), drop(lines, s.c4Dash), drop(labels, s.c4Lbl);
          s.c3Box = s.c3Dash = s.c4Box = s.c4Dash = s.c4Lbl = null;
          deleteDev(s);
          s.dead = true;
          s.phase = 0;
          return;
        }
      }
      if (s.phase === 2 && !s.c4Invalid && i > 0 && (s.isBull ? bars[i - 1].close < s.c4Bottom : bars[i - 1].close > s.c4Top)) {
        s.c4Invalid = true;
        if (s.c4Lbl) Object.assign(s.c4Lbl, { text: "XC4", color: RED });
        if (s.c4Dash) s.c4Dash.color = RED;
        drop(boxes, s.c4Box);
        s.c4Box = null;
      }
      if (!s.confirmed && s.phase !== 0 && s.cisdLevel !== null && s.cisdIndex !== null && (s.isBull ? b.close > s.cisdLevel : b.close < s.cisdLevel)) confirmCisd(s, i, i);
    };

    // CISD levels on the chart's own candles
    const up = (k) => bars[k].close > bars[k].open;
    const dw = (k) => bars[k].close < bars[k].open;
    const doji = (k) => bars[k].close === bars[k].open;
    const side = () => ({ level: null, index: null, reclaimed: false, bar: null });
    const bull = side(), bear = side();
    let h0 = bars[0].high, l0 = bars[0].low, h1 = h0, l1 = l0;
    let buy = null, sell = null;

    for (let i = 0; i < n; i++) {
      const b = bars[i];
      const changed = i > 0 && groupOf[i] !== groupOf[i - 1];
      // what these were on the bar before
      const wasBull = { ...bull }, wasBear = { ...bear };

      if (changed) (h1 = h0), (l1 = l0), (h0 = b.high), (l0 = b.low);
      if (b.high >= h0) h0 = b.high;
      if (b.low <= l0) l0 = b.low;

      if (b.low === l0 && b.low < l1) {
        if (i >= 1 && (dw(i) || doji(i)) && (up(i - 1) || doji(i - 1)) && !(doji(i) && doji(i - 1))) {
          bull.level = b.open;
          bull.index = i;
        } else
          for (let k = 2; k <= 10 && k <= i; k++) {
            if (bars[i - k].low < b.low) break;
            if ((up(i - k) || doji(i - k)) && dw(i - k + 1)) {
              const start = k - 1;
              bull.level = bars[i - start].open;
              bull.index = i - start;
              for (let j = start; j >= 0; j--)
                if (bars[i - j].open > bull.level && dw(i - j)) (bull.level = bars[i - j].open), (bull.index = i - j);
              if (bull.level < b.open) (bull.level = b.close > b.open ? b.high : b.open), (bull.index = i);
              break;
            }
          }
      }
      if (b.high === h0 && b.high > h1) {
        if (i >= 1 && (up(i) || doji(i)) && (dw(i - 1) || doji(i - 1)) && !(doji(i) && doji(i - 1))) {
          bear.level = b.open;
          bear.index = i;
        } else
          for (let k = 2; k <= 10 && k <= i; k++) {
            if (bars[i - k].high > b.high) break;
            if ((dw(i - k) || doji(i - k)) && up(i - k + 1)) {
              const start = k - 1;
              bear.level = bars[i - start].open;
              bear.index = i - start;
              for (let j = start; j >= 0; j--)
                if (bars[i - j].open < bear.level && up(i - j)) (bear.level = bars[i - j].open), (bear.index = i - j);
              if (bear.level > b.open) (bear.level = b.close < b.open ? b.low : b.open), (bear.index = i);
              break;
            }
          }
      }

      for (const [s, was, isBull] of [[bull, wasBull, true], [bear, wasBear, false]]) {
        if (s.index !== null && s.index !== was.index) (s.reclaimed = false), (s.bar = null);
        if (s.level !== null && !s.reclaimed && (isBull ? b.close > s.level : b.close < s.level)) {
          s.reclaimed = true;
          s.bar = i;
          if (isBull ? l0 < l1 : h0 > h1) drawEarly(isBull, s.level, s.index, i);
        }
      }

      if (changed) {
        const newest = htfCandles[0], prior = htfCandles[1];
        if (newest) Object.assign(state, { prevHigh: newest.h, prevLow: newest.l, prevHighBar: newest.hBar, prevLowBar: newest.lBar });
        if (prior) Object.assign(state, { prevPrevHigh: prior.h, prevPrevLow: prior.l, prevPrevHighBar: prior.hBar, prevPrevLowBar: prior.lBar });
        htfCandles.unshift({ o: b.open, h: b.high, l: b.low, c: b.close, hBar: i, lBar: i, buy: false, sell: false });
        if (htfCandles.length > p.candles) htfCandles.pop();
        htfOpenBar = i;
        if (p.showLH) {
          if (hl.length) (hl[0].x2 = i), (ll[0].x2 = i);
          hl.unshift(line(i, b.high, i, b.high, p.lhColor, p.lhStyle, p.lhWidth));
          ll.unshift(line(i, b.low, i, b.low, p.lhColor, p.lhStyle, p.lhWidth));
          if (hl.length > p.candles) lines.delete(hl.pop()), lines.delete(ll.pop());
        }
        if (p.showVlines) {
          vlines.unshift({ time: b.time, color: rgba(p.vColor, 0.4), style: look(p.vStyle), width: p.vWidth });
          if (vlines.length > p.candles) vlines.pop();
        }
      } else if (htfCandles.length) {
        const c = htfCandles[0];
        if (b.high > c.h) (c.h = b.high), (c.hBar = i);
        if (b.low < c.l) (c.l = b.low), (c.lBar = i);
        c.c = b.close;
      }
      if (p.showLH && htfCandles.length && hl.length) {
        Object.assign(hl[0], { y1: htfCandles[0].h, y2: htfCandles[0].h, x2: i });
        Object.assign(ll[0], { y1: htfCandles[0].l, y2: htfCandles[0].l, x2: i });
      }

      // C2: the period that just closed swept the one before it and closed back inside
      let buyNow = false, sellNow = false;
      if (changed && groupOf[i] >= 2) {
        const last = groups[groupOf[i] - 1], before = groups[groupOf[i] - 2];
        buyNow = p.bias !== "Bearish" && last.l < before.l && last.c > before.l;
        sellNow = p.bias !== "Bullish" && last.h > before.h && last.c < before.h;
      }
      if (buyNow && wasBull.reclaimed) dropEarly(early[true].pop());
      if (sellNow && wasBear.reclaimed) dropEarly(early[false].pop());

      const ctx = (was, isBull) => ({
        changed,
        extreme: isBull ? state.prevLow : state.prevHigh,
        extremeBar: isBull ? state.prevLowBar : state.prevHighBar,
        sweepPrice: isBull ? state.prevPrevLow : state.prevPrevHigh,
        sweepBar: isBull ? state.prevPrevLowBar : state.prevPrevHighBar,
        level: was.level, index: was.index, reclaimed: was.reclaimed, reclaimBar: was.bar,
      });
      buy = processC2(buyNow, true, ctx(wasBull, true), i, buy);
      sell = processC2(sellNow, false, ctx(wasBear, false), i, sell);
      if (buyNow && htfCandles[2]) htfCandles[2].buy = true;
      if (sellNow && htfCandles[2]) htfCandles[2].sell = true;
      follow(buy, i);
      follow(sell, i);
    }

    // the higher-timeframe candles drawn to the right of the chart
    if (valid && htfCandles.length && !p.hideHtf) {
      const count = htfCandles.length;
      const start = n - 1 + p.offset + 10;
      const left = (k) => start + 3 * (count - 1 - k);
      htfCandles.forEach((c, k) => {
        const isUp = c.c >= c.o;
        const x = left(k), mid = x + 1, eq = (c.h + c.l) / 2;
        const top = Math.max(c.o, c.c), bot = Math.min(c.o, c.c);
        const body = isUp ? p.bullBody : p.bearBody;
        add(boxes, { x1: x, x2: x + 2, y1: top, y2: bot, color: ink(body), border: ink(isUp ? p.borderBull : p.borderBear) });
        const wick = isUp ? p.wickBull : p.wickBear;
        line(mid, c.h, mid, top, wick, "Solid", 1);
        line(mid, c.l, mid, bot, wick, "Solid", 1);
        if (p.showEq && k > 0) line(mid, eq, left(k - 1) + 1, eq, p.eqColor, p.eqStyle, p.eqWidth);
        if (p.showSweep && (c.buy || c.sell) && k > 0) {
          const price = c.buy ? c.l : c.h;
          line(mid, price, left(k - 1) + 1, price, p.sweepColor, p.sweepStyle, p.sweepWidth);
        }
      });
      if (p.showOpen && htfOpenBar !== null) {
        const open = groups[groups.length - 1].o;
        line(htfOpenBar, open, left(0) + 2, open, p.openColor, p.openStyle, p.openWidth);
      }
    }

    // dashboard
    const tables = [];
    if (p.showDash) {
      const day = new Date(bars[n - 1].time * 1000).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
      const ticker = String(p.chartSymbol || "").split(":").pop();
      const cell = (text) => ({ text, color: p.dashText, bg: p.dashBg });
      const rows = [
        [{ text: "Fractal Model [Pro+]", color: p.dashBg, bg: p.dashText }],
        [cell(`Alignment : ${ltf}-${htf}`)],
        [cell(`Bias : ${p.bias}`)],
        [cell(ticker ? `${ticker}  |  ${day}` : day)],
      ];
      if (!valid) rows.push([{ text: `⚠ Switch to ${ltf === curTf ? "a supported timeframe" : `${ltf} or lower`} (now: ${curTf})`, color: "#ffffff", bg: "#cc0000" }]);
      const where = `${p.dashVert}_${p.dashHorz}`.toLowerCase();
      tables.push({ position: where, rows });
    }

    return {
      ...out,
      drawings: { lines: [...lines].slice(-500), boxes: [...boxes].slice(-500), labels: [...labels].slice(-500) },
      vlines,
      tables,
    };
  },
};
