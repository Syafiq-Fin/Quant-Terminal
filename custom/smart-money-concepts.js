// Smart Money Concepts [LuxAlgo]: market structure (BOS / CHoCH, swing and internal), swing point
// labels (HH, HL, LH, LL), strong / weak highs and lows, order blocks, equal highs and lows (EQH / EQL),
// fair value gaps, previous day / week / month highs and lows, and premium / equilibrium / discount zones.
// Converted from the Pine Script v5 "Smart Money Concepts [LuxAlgo]" to a Quant Terminal indicator.
//
// This work is licensed under a Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0) https://creativecommons.org/licenses/by-nc-sa/4.0/
// © LuxAlgo
//
// What is different from the original (nothing else is left out):
// - The original's alerts become 16 `signal` outputs (1 on the bar where the event happened).
// - Fair value gaps on a higher timeframe: the original asks for the higher candle with lookahead,
//   so on history it already knows the whole new candle's high and low. Here the new candle's high and
//   low are only what the chart bars have shown so far, so nothing looks into the future.
// - Order blocks and levels are drawn from the last bar, like the original does on its last bar.
// - Strong / weak high and low and the premium / discount zones use the state the original had at the
//   start of its last bar (it draws them before it looks at that bar's new swing points).
// - Fair value gap boxes are kept at the newest 500 together with the other boxes, the other drawings
//   at 500 each, like the original's limits (the newest are kept).

const GREEN = '#089981';
const RED = '#F23645';
const BLUE = '#2157f3';
const GRAY = '#878b94';
const MONO_BULLISH = '#b2b5be';
const MONO_BEARISH = '#5d606b';
const BULLISH = 1;
const BEARISH = -1;
const MAX_DRAWINGS = 500;
const AHEAD = 20; // bars to the right of the last bar where the level lines end

const SIZES = ['tiny', 'small', 'normal'];
const SHOW = ['All', 'BOS', 'CHoCH'];
const LINE_STYLES = ['Solid', 'Dashed', 'Dotted'];
const FVG_FRAMES = ['Chart', '5m', '15m', '30m', '1h', '4h', '1D', '1W'];

// The 16 alerts of the original, in its order: output key and alert title.
const ALERTS = [
  ['internalBullishBOS', 'Internal Bullish BOS'],
  ['internalBullishCHoCH', 'Internal Bullish CHoCH'],
  ['internalBearishBOS', 'Internal Bearish BOS'],
  ['internalBearishCHoCH', 'Internal Bearish CHoCH'],
  ['swingBullishBOS', 'Bullish BOS'],
  ['swingBullishCHoCH', 'Bullish CHoCH'],
  ['swingBearishBOS', 'Bearish BOS'],
  ['swingBearishCHoCH', 'Bearish CHoCH'],
  ['internalBullishOrderBlock', 'Bullish Internal OB Breakout'],
  ['internalBearishOrderBlock', 'Bearish Internal OB Breakout'],
  ['swingBullishOrderBlock', 'Bullish Swing OB Breakout'],
  ['swingBearishOrderBlock', 'Bearish Swing OB Breakout'],
  ['equalHighs', 'Equal Highs'],
  ['equalLows', 'Equal Lows'],
  ['bullishFairValueGap', 'Bullish FVG'],
  ['bearishFairValueGap', 'Bearish FVG'],
];

// ---------------------------------------------------------------------------------------------
// Settings

const bool = (key, label, d, group, extra = {}) => ({ key, label, type: 'bool', default: d, group, ...extra });
const pick = (key, label, d, options, group, extra = {}) => ({ key, label, type: 'select', default: d, options, group, legend: false, ...extra });
const hue = (key, label, d, group, extra = {}) => ({ key, label, type: 'color', default: d, group, ...extra });
const whole = (key, label, d, group, extra = {}) => ({ key, label, type: 'int', default: d, group, legend: false, ...extra });

const SMART = 'Smart Money Concepts';
const INTERNAL = 'Real Time Internal Structure';
const SWING = 'Real Time Swing Structure';
const BLOCKS = 'Order Blocks';
const EQUAL = 'EQH/EQL';
const GAPS = 'Fair Value Gaps';
const LEVELS = 'Highs & Lows MTF';
const ZONES = 'Premium & Discount Zones';

const INPUTS = [
  pick('mode', 'Mode', 'Historical', ['Historical', 'Present'], SMART, { tooltip: 'Allows to display historical Structure or only the recent ones' }),
  pick('style', 'Style', 'Colored', ['Colored', 'Monochrome'], SMART, { tooltip: 'Indicator color theme' }),
  bool('showTrend', 'Color Candles', false, SMART, { tooltip: 'Display additional candles with a color reflecting the current trend detected by structure' }),

  bool('showInternals', 'Show Internal Structure', true, INTERNAL, { tooltip: 'Display internal market structure' }),
  pick('internalBull', 'Bullish Structure', 'All', SHOW, INTERNAL, { inline: 'ibull' }),
  hue('internalBullColor', 'Bullish colour', GREEN, INTERNAL, { inline: 'ibull', legend: false }),
  pick('internalBear', 'Bearish Structure', 'All', SHOW, INTERNAL, { inline: 'ibear' }),
  hue('internalBearColor', 'Bearish colour', RED, INTERNAL, { inline: 'ibear', legend: false }),
  bool('confluence', 'Confluence Filter', false, INTERNAL, { legend: false, tooltip: 'Filter non significant internal structure breakouts' }),
  pick('internalSize', 'Internal Label Size', 'tiny', SIZES, INTERNAL),

  bool('showStructure', 'Show Swing Structure', true, SWING, { tooltip: 'Display swing market Structure' }),
  pick('swingBull', 'Bullish Structure', 'All', SHOW, SWING, { inline: 'bull' }),
  hue('swingBullColor', 'Bullish colour', GREEN, SWING, { inline: 'bull', legend: false }),
  pick('swingBear', 'Bearish Structure', 'All', SHOW, SWING, { inline: 'bear' }),
  hue('swingBearColor', 'Bearish colour', RED, SWING, { inline: 'bear', legend: false }),
  pick('swingSize', 'Swing Label Size', 'small', SIZES, SWING),
  bool('showSwings', 'Show Swings Points', false, SWING, { inline: 'swings', legend: false, tooltip: 'Display swing point as labels on the chart' }),
  { key: 'swingsLength', label: 'Swing length', type: 'int', default: 50, min: 10, group: SWING, inline: 'swings' },
  bool('showHighLow', 'Show Strong/Weak High/Low', true, SWING, { tooltip: 'Highlight most recent strong and weak high/low points on the chart' }),

  bool('showInternalOb', 'Internal Order Blocks', true, BLOCKS, { inline: 'iob', tooltip: 'Display internal order blocks on the chart\n\nNumber of internal order blocks to display on the chart' }),
  whole('internalObSize', 'Internal order blocks to show', 5, BLOCKS, { inline: 'iob', min: 1, max: 20 }),
  bool('showSwingOb', 'Swing Order Blocks', false, BLOCKS, { inline: 'ob', tooltip: 'Display swing order blocks on the chart\n\nNumber of internal swing blocks to display on the chart' }),
  whole('swingObSize', 'Swing order blocks to show', 5, BLOCKS, { inline: 'ob', min: 1, max: 20 }),
  pick('obFilter', 'Order Block Filter', 'Atr', ['Atr', 'Cumulative Mean Range'], BLOCKS, { tooltip: 'Method used to filter out volatile order blocks \n\nIt is recommended to use the cumulative mean range method when a low amount of data is available' }),
  pick('obMitigation', 'Order Block Mitigation', 'High/Low', ['Close', 'High/Low'], BLOCKS, { tooltip: 'Select what values to use for order block mitigation' }),
  hue('internalBullObColor', 'Internal Bullish OB', '#3179f5', BLOCKS, { legend: false }),
  hue('internalBearObColor', 'Internal Bearish OB', '#f77c80', BLOCKS, { legend: false }),
  hue('swingBullObColor', 'Bullish OB', '#1848cc', BLOCKS, { legend: false }),
  hue('swingBearObColor', 'Bearish OB', '#b22833', BLOCKS, { legend: false }),

  bool('showEqual', 'Equal High/Low', true, EQUAL, { tooltip: 'Display equal highs and equal lows on the chart' }),
  whole('eqLength', 'Bars Confirmation', 3, EQUAL, { min: 1, tooltip: 'Number of bars used to confirm equal highs and equal lows' }),
  { key: 'eqThreshold', label: 'Threshold', type: 'float', default: 0.1, min: 0, max: 0.5, group: EQUAL, legend: false, tooltip: 'Sensitivity threshold in a range (0, 1) used for the detection of equal highs & lows\n\nLower values will return fewer but more pertinent results' },
  pick('eqSize', 'Label Size', 'tiny', SIZES, EQUAL),

  bool('showFvg', 'Fair Value Gaps', false, GAPS, { tooltip: 'Display fair values gaps on the chart' }),
  bool('fvgAuto', 'Auto Threshold', true, GAPS, { legend: false, tooltip: 'Filter out non significant fair value gaps' }),
  pick('fvgTf', 'Timeframe', 'Chart', FVG_FRAMES, GAPS, { tooltip: 'Fair value gaps timeframe. Chart uses the chart timeframe; a timeframe lower than the chart also uses the chart.' }),
  hue('fvgBullColor', 'Bullish FVG', '#00ff68', GAPS, { legend: false }),
  hue('fvgBearColor', 'Bearish FVG', '#ff0008', GAPS, { legend: false }),
  whole('fvgExtend', 'Extend FVG', 1, GAPS, { min: 0, tooltip: 'Determine how many bars to extend the Fair Value Gap boxes on chart' }),

  bool('showDaily', 'Daily', false, LEVELS, { inline: 'daily', legend: false }),
  pick('dailyStyle', 'Daily line style', 'Solid', LINE_STYLES, LEVELS, { inline: 'daily' }),
  hue('dailyColor', 'Daily colour', BLUE, LEVELS, { inline: 'daily', legend: false }),
  bool('showWeekly', 'Weekly', false, LEVELS, { inline: 'weekly', legend: false }),
  pick('weeklyStyle', 'Weekly line style', 'Solid', LINE_STYLES, LEVELS, { inline: 'weekly' }),
  hue('weeklyColor', 'Weekly colour', BLUE, LEVELS, { inline: 'weekly', legend: false }),
  bool('showMonthly', 'Monthly', false, LEVELS, { inline: 'monthly', legend: false }),
  pick('monthlyStyle', 'Monthly line style', 'Solid', LINE_STYLES, LEVELS, { inline: 'monthly' }),
  hue('monthlyColor', 'Monthly colour', BLUE, LEVELS, { inline: 'monthly', legend: false }),

  bool('showZones', 'Premium/Discount Zones', false, ZONES, { tooltip: 'Display premium, discount, and equilibrium zones on chart' }),
  hue('premiumColor', 'Premium Zone', RED, ZONES, { legend: false }),
  hue('equilibriumColor', 'Equilibrium Zone', GRAY, ZONES, { legend: false }),
  hue('discountColor', 'Discount Zone', GREEN, ZONES, { legend: false }),
];

const DEFAULTS = Object.fromEntries(INPUTS.map((i) => [i.key, i.default]));

// The settings with every missing one filled in with its default.
function settings(p) {
  const c = { ...DEFAULTS };
  for (const k in p || {}) if (p[k] !== undefined && p[k] !== null) c[k] = p[k];
  c.swingsLength = Math.max(10, Math.round(+c.swingsLength) || 50);
  c.eqLength = Math.max(1, Math.round(+c.eqLength) || 3);
  c.internalObSize = Math.min(20, Math.max(1, Math.round(+c.internalObSize) || 5));
  c.swingObSize = Math.min(20, Math.max(1, Math.round(+c.swingObSize) || 5));
  c.fvgExtend = Math.max(0, Math.round(+c.fvgExtend) || 0);
  return c;
}

// Pine's color.new(hex, transparency): transparency 0 is solid, 100 is invisible.
function fade(hex, transparency) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex));
  if (!m) return hex;
  const v = parseInt(m[1], 16);
  const alpha = Math.round((100 - transparency)) / 100;
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${alpha})`;
}

// ---------------------------------------------------------------------------------------------
// Small helpers

// Highest (or lowest) of the last `size` values, current one included; NaN until there are `size`.
function windowExtreme(values, size, wantMax) {
  const n = values.length;
  const out = new Array(n).fill(NaN);
  const queue = []; // indexes, best value first
  let head = 0;
  for (let i = 0; i < n; i++) {
    const v = values[i];
    while (queue.length > head && (wantMax ? values[queue[queue.length - 1]] <= v : values[queue[queue.length - 1]] >= v)) queue.pop();
    queue.push(i);
    if (queue[head] <= i - size) head++;
    if (i >= size - 1) out[i] = values[queue[head]];
  }
  return out;
}

// Pine's leg(size): 1 (bullish) or 0 (bearish) on every bar. It flips to 0 when the high `size` bars ago
// is higher than the highest of the bars since, and to 1 when the low then is lower than the lowest since.
function legSeries(high, low, size) {
  const n = high.length;
  const highest = windowExtreme(high, size, true);
  const lowest = windowExtreme(low, size, false);
  const leg = new Array(n).fill(0);
  let now = 0;
  for (let i = 0; i < n; i++) {
    if (i >= size) {
      if (high[i - size] > highest[i]) now = 0;
      else if (low[i - size] < lowest[i]) now = 1;
    }
    leg[i] = now;
  }
  return leg;
}

// Pine's `a != b` for numbers: false when one of them is na.
const differs = (a, b) => a === a && b === b && a !== b;

// Seconds of one chart bar: from the chart's timeframe, else the middle gap between the last bars.
function chartSeconds(bars, p, ta) {
  if (p.chartTf) {
    try {
      return ta.tfSeconds(p.chartTf);
    } catch {
      // fall through to the gaps
    }
  }
  const gaps = [];
  for (let i = Math.max(1, bars.length - 60); i < bars.length; i++) {
    const g = bars[i].time - bars[i - 1].time;
    if (g > 0) gaps.push(g);
  }
  if (!gaps.length) return 0;
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

// ---------------------------------------------------------------------------------------------
// Drawings: the lists, with Pine's "keep only the newest" and Present mode (one per kind)

function makeCanvas(present) {
  const lists = { lines: [], labels: [], boxes: [] };
  const slots = new Map();
  return {
    lists,
    // Adds a drawing. In Present mode a drawing with a slot replaces the one before it in that slot.
    add(kind, item, slot) {
      if (present && slot) {
        const old = slots.get(`${kind}:${slot}`);
        if (old) old.dead = true;
        slots.set(`${kind}:${slot}`, item);
      }
      lists[kind].push(item);
    },
    // The ones still standing, the newest `max` of each kind.
    result(extra = {}) {
      const out = {};
      for (const kind in lists) {
        const alive = lists[kind].filter((d) => !d.dead);
        const more = extra[kind] || [];
        const room = Math.max(0, MAX_DRAWINGS - more.length);
        out[kind] = [...alive.slice(Math.max(0, alive.length - room)), ...more];
      }
      return out;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The state of one run (what Pine keeps in `var`)

function pivotState() {
  return { cur: NaN, last: NaN, crossed: false, idx: NaN, prev: NaN };
}

function makeState(n) {
  return {
    swHigh: pivotState(),
    swLow: pivotState(),
    intHigh: pivotState(),
    intLow: pivotState(),
    eqHigh: pivotState(),
    eqLow: pivotState(),
    swTrend: 0,
    intTrend: 0,
    trailing: { top: NaN, bottom: NaN, idx: NaN, lastTop: NaN, lastBottom: NaN },
    intObs: [],
    swObs: [],
    gaps: [],
    cumDelta: 0,
    signals: Object.fromEntries(ALERTS.map(([key]) => [key, new Array(n).fill(0)])),
  };
}

// ---------------------------------------------------------------------------------------------
// Section: volatility, parsed highs and lows (used by order blocks) and ATR

function volatilitySeries(bars, cfg, ta) {
  const n = bars.length;
  const atr = ta.atr(bars, 200);
  const parsedHighs = new Array(n);
  const parsedLows = new Array(n);
  let cumTr = 0;
  for (let i = 0; i < n; i++) {
    const b = bars[i];
    if (i > 0) cumTr += Math.max(b.high - b.low, Math.abs(b.high - bars[i - 1].close), Math.abs(b.low - bars[i - 1].close));
    // ta.tr is na on the first bar, so the running total starts on the second one
    const measure = cfg.obFilter === 'Atr' ? atr[i] : cumTr / i;
    const wild = b.high - b.low >= 2 * measure;
    parsedHighs[i] = wild ? b.low : b.high;
    parsedLows[i] = wild ? b.high : b.low;
  }
  return { atr, parsedHighs, parsedLows };
}

// ---------------------------------------------------------------------------------------------
// Section: swing points (getCurrentStructure)

function drawEqual(ctx, cfg, colors, piv, level, size, i, isHigh) {
  const color = isHigh ? colors.swingBear : colors.swingBull;
  const slot = isHigh ? 'eqh' : 'eql';
  ctx.add('lines', { x1: piv.idx, y1: piv.cur, x2: i - size, y2: level, color, width: 1, style: 'dotted' }, slot);
  ctx.add('labels', {
    x: Math.round(0.5 * (piv.idx + i - size)), y: level, text: isHigh ? 'EQH' : 'EQL',
    position: isHigh ? 'above' : 'below', color, size: cfg.eqSize,
  }, slot);
}

// One call of getCurrentStructure: kind is 'swing', 'internal' or 'equal'.
function swingPoints(run, kind, i) {
  const { s, bars, cfg, ctx, colors, legs, atr } = run;
  const leg = legs[kind];
  if (i === 0 || leg[i] === leg[i - 1]) return; // not the start of a new leg
  const size = kind === 'swing' ? cfg.swingsLength : kind === 'internal' ? 5 : cfg.eqLength;
  const bar = bars[i - size];
  const bullishLeg = leg[i] > leg[i - 1];
  const trail = s.trailing;
  const choose = (swing, internal, equal) => (kind === 'swing' ? swing : kind === 'internal' ? internal : equal);

  if (bullishLeg) {
    const piv = choose(s.swLow, s.intLow, s.eqLow);
    if (kind === 'equal' && Math.abs(piv.cur - bar.low) < cfg.eqThreshold * atr[i]) {
      drawEqual(ctx, cfg, colors, piv, bar.low, size, i, false);
      s.signals.equalLows[i] = 1;
    }
    piv.last = piv.cur;
    piv.cur = bar.low;
    piv.crossed = false;
    piv.idx = i - size;
    if (kind === 'swing') {
      trail.bottom = piv.cur;
      trail.idx = piv.idx;
      trail.lastBottom = piv.idx;
      if (cfg.showSwings)
        ctx.add('labels', { x: piv.idx, y: piv.cur, text: piv.cur < piv.last ? 'LL' : 'HL', position: 'below', color: colors.swingBull, size: 'small' }, 'swing-low');
    }
  } else {
    const piv = choose(s.swHigh, s.intHigh, s.eqHigh);
    if (kind === 'equal' && Math.abs(piv.cur - bar.high) < cfg.eqThreshold * atr[i]) {
      drawEqual(ctx, cfg, colors, piv, bar.high, size, i, true);
      s.signals.equalHighs[i] = 1;
    }
    piv.last = piv.cur;
    piv.cur = bar.high;
    piv.crossed = false;
    piv.idx = i - size;
    if (kind === 'swing') {
      trail.top = piv.cur;
      trail.idx = piv.idx;
      trail.lastTop = piv.idx;
      if (cfg.showSwings)
        ctx.add('labels', { x: piv.idx, y: piv.cur, text: piv.cur > piv.last ? 'HH' : 'LH', position: 'above', color: colors.swingBear, size: 'small' }, 'swing-high');
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Section: trailing swing extremes (strong / weak high and low)

function updateTrailing(s, bar, i) {
  const t = s.trailing;
  t.top = Math.max(bar.high, t.top); // stays na until the first swing high, like Pine's math.max
  t.lastTop = t.top === bar.high ? i : t.lastTop;
  t.bottom = Math.min(bar.low, t.bottom);
  t.lastBottom = t.bottom === bar.low ? i : t.lastBottom;
}

function highLowDrawings(snap, colors, n) {
  const out = { lines: [], labels: [] };
  const right = n - 1 + AHEAD;
  if (Number.isFinite(snap.top) && Number.isFinite(snap.lastTop)) {
    out.lines.push({ x1: snap.lastTop, y1: snap.top, x2: right, y2: snap.top, color: colors.swingBear, width: 1 });
    out.labels.push({ x: right, y: snap.top, text: snap.bias === BEARISH ? 'Strong High' : 'Weak High', position: 'above', color: colors.swingBear, size: 'tiny' });
  }
  if (Number.isFinite(snap.bottom) && Number.isFinite(snap.lastBottom)) {
    out.lines.push({ x1: snap.lastBottom, y1: snap.bottom, x2: right, y2: snap.bottom, color: colors.swingBull, width: 1 });
    out.labels.push({ x: right, y: snap.bottom, text: snap.bias === BULLISH ? 'Strong Low' : 'Weak Low', position: 'below', color: colors.swingBull, size: 'tiny' });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Section: premium / equilibrium / discount zones

function zoneDrawings(snap, cfg, colors, n) {
  const out = { boxes: [], labels: [] };
  const { top, bottom } = snap;
  if (!Number.isFinite(top) || !Number.isFinite(bottom) || !Number.isFinite(snap.idx)) return out;
  const mid = Math.round(0.5 * (snap.idx + n - 1));
  const zone = (labelY, labelX, boxTop, boxBottom, text, color, position) => {
    out.boxes.push({ x1: snap.idx, y1: boxTop, x2: n - 1, y2: boxBottom, color: fade(color, 80) });
    out.labels.push({ x: labelX, y: labelY, text, position, color, size: 'small' });
  };
  zone(top, mid, top, 0.95 * top + 0.05 * bottom, 'Premium', colors.premium, 'above');
  zone((top + bottom) / 2, n - 1, 0.525 * top + 0.475 * bottom, 0.525 * bottom + 0.475 * top, 'Equilibrium', cfg.equilibriumColor, 'right');
  zone(bottom, mid, 0.95 * bottom + 0.05 * top, bottom, 'Discount', colors.discount, 'below');
  return out;
}

// ---------------------------------------------------------------------------------------------
// Section: order blocks

function storeOrderBlock(run, piv, internal, bias, i) {
  const { s, parsedHighs, parsedLows } = run;
  if (!(piv.idx < i)) return;
  const source = bias === BEARISH ? parsedHighs : parsedLows;
  // the slice from the pivot bar up to (not including) this bar; the first extreme wins a tie
  let at = piv.idx;
  for (let k = piv.idx + 1; k < i; k++) if (bias === BEARISH ? source[k] > source[at] : source[k] < source[at]) at = k;
  const list = internal ? s.intObs : s.swObs;
  if (list.length >= 100) list.pop();
  list.unshift({ high: parsedHighs[at], low: parsedLows[at], idx: at, bias });
}

// deleteOrderBlocks: an order block ends when price gets through it.
function mitigateOrderBlocks(run, internal, i) {
  const { s, cfg, bars } = run;
  const list = internal ? s.intObs : s.swObs;
  const bar = bars[i];
  const bearSource = cfg.obMitigation === 'Close' ? bar.close : bar.high;
  const bullSource = cfg.obMitigation === 'Close' ? bar.close : bar.low;
  const kept = list.filter((ob) => {
    const crossed = ob.bias === BEARISH ? bearSource > ob.high : ob.bias === BULLISH ? bullSource < ob.low : false;
    if (crossed) {
      const key = `${internal ? 'internal' : 'swing'}${ob.bias === BEARISH ? 'Bearish' : 'Bullish'}OrderBlock`;
      s.signals[key][i] = 1;
    }
    return !crossed;
  });
  if (kept.length !== list.length) {
    list.length = 0;
    list.push(...kept);
  }
}

function orderBlockBoxes(run, internal, n) {
  const { s, cfg, colors } = run;
  const list = internal ? s.intObs : s.swObs;
  const count = internal ? cfg.internalObSize : cfg.swingObSize;
  const mono = cfg.style === 'Monochrome';
  return list.slice(0, Math.min(count, list.length)).map((ob) => {
    const bear = ob.bias === BEARISH;
    const color = mono ? fade(bear ? MONO_BEARISH : MONO_BULLISH, 80)
      : fade(internal ? (bear ? cfg.internalBearObColor : cfg.internalBullObColor) : (bear ? cfg.swingBearObColor : cfg.swingBullObColor), 80);
    const box = { x1: ob.idx, y1: ob.high, x2: n - 1, y2: ob.low, extend: 'right', color };
    if (!internal) box.border = color;
    return box;
  });
}

// ---------------------------------------------------------------------------------------------
// Section: structure breaks (displayStructure)

function shouldShow(mode, tag) {
  return mode === 'All' || (mode === 'BOS' && tag !== 'CHoCH') || (mode === 'CHoCH' && tag === 'CHoCH');
}

function drawStructure(run, piv, tag, color, internal, bullish, i) {
  const { cfg, ctx } = run;
  const slot = `${internal ? 'internal' : 'swing'}-${bullish ? 'bull' : 'bear'}`;
  ctx.add('lines', { x1: piv.idx, y1: piv.cur, x2: i, y2: piv.cur, color, width: 1, style: internal ? 'dashed' : 'solid' }, slot);
  ctx.add('labels', {
    x: Math.round(0.5 * (piv.idx + i)), y: piv.cur, text: tag, position: bullish ? 'above' : 'below',
    color, size: internal ? cfg.internalSize : cfg.swingSize,
  }, slot);
}

function structureBreaks(run, internal, i) {
  const { s, bars, cfg } = run;
  const bar = bars[i];
  const prevClose = i > 0 ? bars[i - 1].close : NaN;
  const mono = cfg.style === 'Monochrome';
  const tail = internal ? 'internal' : 'swing';
  const wantsBlocks = internal ? cfg.showInternalOb : cfg.showSwingOb;
  const wantsLines = internal ? cfg.showInternals : cfg.showStructure;
  // the confluence filter compares the wick above the body with the wick below it
  const bullishBar = !cfg.confluence || bar.high - Math.max(bar.close, bar.open) > Math.min(bar.close, bar.open - bar.low);
  const bearishBar = !cfg.confluence || bar.high - Math.max(bar.close, bar.open) < Math.min(bar.close, bar.open - bar.low);
  const trendKey = internal ? 'intTrend' : 'swTrend';

  const high = internal ? s.intHigh : s.swHigh;
  const extraUp = internal ? differs(s.intHigh.cur, s.swHigh.cur) && bullishBar : true;
  if (bar.close > high.cur && prevClose <= high.prev && !high.crossed && extraUp) {
    const choch = s[trendKey] === BEARISH;
    const tag = choch ? 'CHoCH' : 'BOS';
    s.signals[`${tail}Bullish${choch ? 'CHoCH' : 'BOS'}`][i] = 1;
    high.crossed = true;
    s[trendKey] = BULLISH;
    if (wantsLines && shouldShow(internal ? cfg.internalBull : cfg.swingBull, tag))
      drawStructure(run, high, tag, mono ? MONO_BULLISH : internal ? cfg.internalBullColor : cfg.swingBullColor, internal, true, i);
    if (wantsBlocks) storeOrderBlock(run, high, internal, BULLISH, i);
  }

  const low = internal ? s.intLow : s.swLow;
  const extraDown = internal ? differs(s.intLow.cur, s.swLow.cur) && bearishBar : true;
  if (bar.close < low.cur && prevClose >= low.prev && !low.crossed && extraDown) {
    const choch = s[trendKey] === BULLISH;
    const tag = choch ? 'CHoCH' : 'BOS';
    s.signals[`${tail}Bearish${choch ? 'CHoCH' : 'BOS'}`][i] = 1;
    low.crossed = true;
    s[trendKey] = BEARISH;
    if (wantsLines && shouldShow(internal ? cfg.internalBear : cfg.swingBear, tag))
      drawStructure(run, low, tag, mono ? MONO_BEARISH : internal ? cfg.internalBearColor : cfg.swingBearColor, internal, false, i);
    if (wantsBlocks) storeOrderBlock(run, low, internal, BEARISH, i);
  }
}

// ---------------------------------------------------------------------------------------------
// Section: fair value gaps

// Which chart bars start a new candle of the gap timeframe, or null when it is the chart itself.
function gapBuckets(bars, cfg, chartSec, ta) {
  if (cfg.fvgTf === 'Chart') return null;
  const sec = ta.tfSeconds(cfg.fvgTf);
  if (!(sec > chartSec * 1.05)) return null;
  return bars.map((b) => ta.bucketStart(b.time, cfg.fvgTf));
}

// deleteFairValueGaps: a bullish gap ends when a low drops under its bottom; a bearish one when a high
// goes over its "top" (the original's top for a bearish gap is the lower edge, so it ends sooner).
function removeFilledGaps(s, bar) {
  if (!s.gaps.length) return;
  s.gaps = s.gaps.filter((g) => !((bar.low < g.bottom && g.bias === BULLISH) || (bar.high > g.top && g.bias === BEARISH)));
}

// A tracker of the gap timeframe's candles: the two before the running one, and the running one so far.
function makeGapTracker() {
  return { prev1: null, prev2: null, cur: null };
}

function newGaps(run, bar, i, tracker, buckets) {
  const { s, cfg } = run;
  const startsNew = i === 0 || !buckets || buckets[i] !== buckets[i - 1];
  if (startsNew) {
    tracker.prev2 = tracker.prev1;
    tracker.prev1 = tracker.cur;
    tracker.cur = { open: bar.open, high: bar.high, low: bar.low, close: bar.close, first: i };
  } else {
    const c = tracker.cur;
    c.high = Math.max(c.high, bar.high);
    c.low = Math.min(c.low, bar.low);
    c.close = bar.close;
  }
  const { prev1, prev2 } = tracker;
  const isNew = i > 0 && startsNew; // the original's timeframe.change
  let delta = NaN;
  if (prev1) delta = (prev1.close - prev1.open) / (prev1.open * 100);
  if (isNew && Number.isFinite(delta)) s.cumDelta += Math.abs(delta);
  const threshold = cfg.fvgAuto ? (s.cumDelta / i) * 2 : 0;
  if (!isNew || !prev1 || !prev2) return;

  // the candle just starting is only known by this bar so far
  const currentLow = bar.low;
  const currentHigh = bar.high;
  const bullish = currentLow > prev2.high && prev1.close > prev2.high && delta > threshold;
  const bearish = currentHigh < prev2.low && prev1.close < prev2.low && -delta > threshold;
  const right = i + cfg.fvgExtend;
  const box = (top, bottom, color) => ({ x1: prev1.first, y1: top, x2: right, y2: bottom, color, border: color });
  if (bullish) {
    s.signals.bullishFairValueGap[i] = 1;
    const mid = (currentLow + prev2.high) / 2;
    const color = run.colors.fvgBull;
    s.gaps.unshift({ top: currentLow, bottom: prev2.high, bias: BULLISH, boxes: [box(currentLow, mid, color), box(mid, prev2.high, color)] });
  }
  if (bearish) {
    s.signals.bearishFairValueGap[i] = 1;
    const mid = (currentHigh + prev2.low) / 2;
    const color = run.colors.fvgBear;
    s.gaps.unshift({ top: currentHigh, bottom: prev2.low, bias: BEARISH, boxes: [box(currentHigh, mid, color), box(mid, prev2.low, color)] });
  }
}

// ---------------------------------------------------------------------------------------------
// Section: previous day / week / month high and low

// The previous candle of timeframe `tf` as the original's request.security(high[1], low[1]) sees it at
// the last bar. The chart's own bars are used when they cover that candle from its start, else the
// finished candles in p.frames, else whatever part of it the chart has.
function previousPeriod(bars, tf, chartSec, frames, ta) {
  const n = bars.length;
  const sec = ta.tfSeconds(tf);
  const ratio = chartSec / sec;
  if (ratio > 1.1) return null; // the chart is on a higher timeframe than this level
  const last = bars[n - 1];
  if (ratio >= 0.9) return { top: last.high, bottom: last.low, topAt: n - 1, bottomAt: n - 1 }; // same timeframe

  const current = ta.bucketStart(last.time, tf);
  let end = n - 1;
  while (end >= 0 && ta.bucketStart(bars[end].time, tf) === current) end--;
  let start = -1;
  let covered = false;
  let top = NaN, bottom = NaN, topAt = 0, bottomAt = 0;
  if (end >= 0) {
    const key = ta.bucketStart(bars[end].time, tf);
    let k = end;
    while (k >= 0 && ta.bucketStart(bars[k].time, tf) === key) k--;
    start = k + 1;
    covered = k >= 0;
    top = bars[start].high;
    bottom = bars[start].low;
    topAt = bottomAt = start;
    for (let q = start + 1; q <= end; q++) {
      if (bars[q].high > top) (top = bars[q].high), (topAt = q);
      if (bars[q].low < bottom) (bottom = bars[q].low), (bottomAt = q);
    }
  }
  if (!covered && Array.isArray(frames)) {
    let c = frames.length - 1;
    while (c >= 0 && !(frames[c].time < current)) c--;
    if (c >= 0 && Number.isFinite(frames[c].high) && Number.isFinite(frames[c].low)) {
      top = frames[c].high;
      bottom = frames[c].low;
    }
  }
  if (!Number.isFinite(top) || !Number.isFinite(bottom)) return null;
  return { top, bottom, topAt, bottomAt };
}

function levelDrawings(bars, cfg, p, ta) {
  const out = { lines: [], labels: [] };
  const n = bars.length;
  const chartSec = chartSeconds(bars, p, ta);
  const right = n - 1 + AHEAD;
  const want = [
    [cfg.showDaily, '1D', 'D', cfg.dailyStyle, cfg.dailyColor],
    [cfg.showWeekly, '1W', 'W', cfg.weeklyStyle, cfg.weeklyColor],
    [cfg.showMonthly, '1M', 'M', cfg.monthlyStyle, cfg.monthlyColor],
  ];
  for (const [on, tf, short, style, color] of want) {
    if (!on) continue;
    const lv = previousPeriod(bars, tf, chartSec, p.frames && p.frames[tf], ta);
    if (!lv) continue;
    const look = String(style || 'Solid').toLowerCase();
    out.lines.push({ x1: lv.topAt, y1: lv.top, x2: right, y2: lv.top, color, width: 1, style: look });
    out.lines.push({ x1: lv.bottomAt, y1: lv.bottom, x2: right, y2: lv.bottom, color, width: 1, style: look });
    out.labels.push({ x: right, y: lv.top, text: `P${short}H`, position: 'right', color, size: 'small' });
    out.labels.push({ x: right, y: lv.bottom, text: `P${short}L`, position: 'right', color, size: 'small' });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------

function emptyResult(n) {
  return { ...Object.fromEntries(ALERTS.map(([key]) => [key, new Array(n).fill(0)])), drawings: { lines: [], boxes: [], labels: [] } };
}

export default {
  name: 'Smart Money Concepts [LuxAlgo] (SMC)',
  overlay: true,
  inputs: INPUTS,
  // Only the previous-candle levels need finished higher candles, and only when they are switched on.
  frames: (p) => [...(p.showDaily ? ['1D'] : []), ...(p.showWeekly ? ['1W'] : []), ...(p.showMonthly ? ['1M'] : [])],
  outputs: ALERTS.map(([key, label]) => ({ key, label, color: '#2962ff', signal: true })),
  calc(bars, p, ta) {
    const n = bars.length;
    const cfg = settings(p);
    if (n === 0) return { ...emptyResult(0), ...(cfg.showTrend ? { barColors: [] } : {}) };
    const mono = cfg.style === 'Monochrome';
    const colors = {
      swingBull: mono ? MONO_BULLISH : cfg.swingBullColor,
      swingBear: mono ? MONO_BEARISH : cfg.swingBearColor,
      fvgBull: mono ? fade(MONO_BULLISH, 70) : fade(cfg.fvgBullColor, 70),
      fvgBear: mono ? fade(MONO_BEARISH, 70) : fade(cfg.fvgBearColor, 70),
      premium: mono ? MONO_BEARISH : cfg.premiumColor,
      discount: mono ? MONO_BULLISH : cfg.discountColor,
    };
    const { atr, parsedHighs, parsedLows } = volatilitySeries(bars, cfg, ta);
    const high = bars.map((b) => b.high);
    const low = bars.map((b) => b.low);
    const legs = { swing: legSeries(high, low, cfg.swingsLength), internal: legSeries(high, low, 5) };
    if (cfg.showEqual) legs.equal = legSeries(high, low, cfg.eqLength);

    const s = makeState(n);
    const ctx = makeCanvas(cfg.mode === 'Present');
    const run = { s, bars, cfg, ctx, colors, legs, atr, parsedHighs, parsedLows };
    const chartSec = cfg.showFvg ? chartSeconds(bars, p, ta) : 0;
    const buckets = cfg.showFvg ? gapBuckets(bars, cfg, chartSec, ta) : null;
    const tracker = makeGapTracker();
    const needTrailing = cfg.showHighLow || cfg.showZones;
    const barColors = cfg.showTrend ? new Array(n).fill(null) : null;
    let snap = null;
    const pivots = [s.swHigh, s.swLow, s.intHigh, s.intLow];

    for (let i = 0; i < n; i++) {
      const bar = bars[i];
      // the extra candle colour reads the trend as it stood before this bar
      if (barColors) barColors[i] = s.intTrend === BULLISH ? colors.swingBull : colors.swingBear;
      if (needTrailing) {
        updateTrailing(s, bar, i);
        if (i === n - 1) snap = { ...s.trailing, bias: s.swTrend };
      }
      if (cfg.showFvg) removeFilledGaps(s, bar);

      swingPoints(run, 'swing', i);
      swingPoints(run, 'internal', i);
      if (cfg.showEqual) swingPoints(run, 'equal', i);

      if (cfg.showInternals || cfg.showInternalOb || cfg.showTrend) structureBreaks(run, true, i);
      if (cfg.showStructure || cfg.showSwingOb || cfg.showHighLow) structureBreaks(run, false, i);
      if (cfg.showInternalOb) mitigateOrderBlocks(run, true, i);
      if (cfg.showSwingOb) mitigateOrderBlocks(run, false, i);
      if (cfg.showFvg) newGaps(run, bar, i, tracker, buckets);

      for (const piv of pivots) piv.prev = piv.cur; // ta.crossover also looks at the level on the bar before
    }

    // What the original draws on its last bar.
    const more = { lines: [], labels: [], boxes: [] };
    const add = (from) => {
      for (const kind in more) if (from[kind]) more[kind].push(...from[kind]);
    };
    if (cfg.showFvg) more.boxes.push(...[...s.gaps].reverse().flatMap((g) => g.boxes));
    if (cfg.showInternalOb) more.boxes.push(...orderBlockBoxes(run, true, n));
    if (cfg.showSwingOb) more.boxes.push(...orderBlockBoxes(run, false, n));
    if (snap && cfg.showHighLow) add(highLowDrawings(snap, colors, n));
    if (snap && cfg.showZones) add(zoneDrawings(snap, cfg, colors, n));
    if (cfg.showDaily || cfg.showWeekly || cfg.showMonthly) add(levelDrawings(bars, cfg, p, ta));
    // fair value gaps first in the list, so the newest 500 boxes keep the order blocks and zones
    const gapCount = cfg.showFvg ? s.gaps.length * 2 : 0;
    const fixedBoxes = more.boxes.slice(gapCount);
    const gapBoxes = more.boxes.slice(0, gapCount);
    more.boxes = [...gapBoxes.slice(Math.max(0, gapBoxes.length - Math.max(0, MAX_DRAWINGS - fixedBoxes.length))), ...fixedBoxes];
    const drawings = ctx.result(more);
    drawings.boxes = drawings.boxes.slice(-MAX_DRAWINGS);

    return { ...s.signals, drawings, ...(barColors ? { barColors } : {}) };
  },
};
