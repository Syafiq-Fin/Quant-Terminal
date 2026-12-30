// ATR/EMA Overlay + RSI Heatmap + Volume Surge + Structure Pivot [Combined]
//
// This work is licensed under Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International
// https://creativecommons.org/licenses/by-nc-sa/4.0/
// RSI Heatmap portion (c) BigBeluga
//
// Converted from Pine Script to a Quant Terminal indicator.
//
// Changed for this website (30 Dec 2026):
//   - the Stop Hit alert also fires when the bar that breaks the stop cancels the setup, and no
//     longer fires for a setup that did not exist on the bar before
//   - on a phone screen, a small table replaces the big ones, key levels use short names, and the
//     volume multiple tags, Darvas price tags and signal factor text are left off
//     (the indicator's "On phones show" setting brings everything back)
//   - the signature table starts switched off
//
// One script with eleven parts, each with its own master switch (all on, like the original):
//   1  ATR/EMA overlay    20 SMA, seven EMAs, ATR-multiple dots and an info table (price chart)
//   2  RSI heatmap        RSI line, signal line, support/resistance blocks and a table (own pane)
//   3  Volume surge       background and "1.7x" labels on high-volume bars (price chart)
//   4  Structure pivot    lower-low / higher-low structure with 1st/2nd pivot, stop and two targets
//   5  Stochastic RSI     K and D lines with the 80 / 20 band (own pane)
//   6  Darvas box         a range, a breakout and a cool-down with a retest check
//   7  Chart info         exchange, pair, timeframe, date and a free-text signature table
//   8  Key levels         daily, weekly, monthly ... opens and previous highs / lows, sessions
//   9  21EMA cockpit      a stats table plus ATR-multiple dots and a "3 weeks tight" dot
//  10  Confluence engine  up to 8 factors scored into a grade A to H, buy and sell labels
//  11  Scored engine      ATR + RSI + Stoch RSI, grade A to C, buy and sell labels
//
// Things drawn with force_overlay in the original are on the price chart here: lines are outputs
// with `overlay: true`, boxes / lines / labels are `drawings`, tables use `pane: 'price'`, background
// tints use `priceBgColors`. The RSI, its signal line and the Stochastic RSI live in this
// indicator's own pane.
//
// Left out, and why:
//   - the growth table of the cockpit (EPS and sales growth): request.earnings and
//     request.financial have no data here
//   - the small squares the RSI part draws inside its own pane (Overbought / Squeeze / Oversold
//     tracks): a pane can only hold lines, so only the squares on the price chart are kept
//   - the "Midline Squeeze" settings (they only drove those squares) and the table text sizes,
//     alignments, frame widths and background colours (a table cell here has no font size)
//   - the touch-based alert() calls of the pivot part and the unused "Enable Alerts" switch of the
//     Darvas part (only the alertcondition() ones are kept, as signal outputs)
//   - the ATR-multiple dot character setting (a dot is drawn as a small circle)
// Small differences that could not be avoided are listed in the notes next to each part.

const DAY = 86400;
const NAN = NaN;
const isNum = (v) => typeof v === 'number' && !Number.isNaN(v);
const nanArray = (n) => new Array(n).fill(NAN);
const zeroArray = (n) => new Array(n).fill(0);

// TradingView's colour names (the current palette).
const C = {
  red: '#f23645', orange: '#ff9800', yellow: '#ffeb3b', green: '#089981', aqua: '#00bcd4', blue: '#2962ff',
  purple: '#9c27b0', lime: '#00e676', gray: '#787b86', white: '#ffffff', black: '#363a45',
};
const CLEAR = undefined; // the app's own table background, so price lines behind it don't hide the text
const SIZES = ['tiny', 'small', 'normal', 'large'];
const STYLES = ['solid', 'dashed', 'dotted'];

// ---------------------------------------------------------------------------------------------
// Colours
// ---------------------------------------------------------------------------------------------
function rgbOf(hex) {
  const h = String(hex || '#000000').replace('#', '');
  const v = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h.slice(0, 6), 16) || 0;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
const rgbaText = (r, g, b, a) => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${Math.round(a * 1000) / 1000})`;
// Pine's color.new(hex, transparency) as a colour text. Transparency is 0 (solid) to 100 (gone).
const fade = (hex, transp) => {
  const [r, g, b] = rgbOf(hex);
  return rgbaText(r, g, b, (100 - transp) / 100);
};
// A colour as [r, g, b, alpha] for gradients.
const tone = (hex, transp = 0) => [...rgbOf(hex), (100 - transp) / 100];
// Pine's color.from_gradient: blends two colours (opacity too); the value is held inside the range.
function gradient(v, lo, hi, a, b) {
  if (!isNum(v)) return null;
  const t = hi === lo ? 0 : Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return rgbaText(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t);
}
// Text that Pine drew in plain white or black only to suit its own chart: follow the app's theme.
const themeText = (hex, original) => (String(hex).toLowerCase() === original ? 'text' : hex);

// ---------------------------------------------------------------------------------------------
// Text formats
// ---------------------------------------------------------------------------------------------
// Pine's str.tostring(x, "#.##") family: "0.00", "#.##", "#,###.##", "#.#", "#.00", "0.0".
function fmt(x, pattern) {
  if (!isNum(x)) return 'NaN';
  const [intPart, fracPart = ''] = pattern.split('.');
  const minInt = (intPart.match(/0/g) || []).length;
  const minFrac = (fracPart.match(/0/g) || []).length;
  let [a, b = ''] = Math.abs(x).toFixed(fracPart.length).split('.');
  while (b.length > minFrac && b.endsWith('0')) b = b.slice(0, -1);
  a = a.replace(/^0+/, '');
  if (a.length < minInt) a = a.padStart(minInt, '0');
  if (!a && !b) a = '0';
  if (!a) a = '0';
  if (intPart.includes(',')) a = a.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const text = a + (b ? `.${b}` : '');
  return x < 0 && /[1-9]/.test(text) ? `-${text}` : text;
}
// How many decimals the chart's prices use (stands in for Pine's format.mintick).
function priceDigits(bars) {
  let d = 0;
  for (let i = Math.max(0, bars.length - 60); i < bars.length && d < 8; i++)
    for (const v of [bars[i].open, bars[i].high, bars[i].low, bars[i].close]) {
      if (!isNum(v)) continue;
      while (d < 8 && Math.abs(Number(v.toFixed(d)) - v) > 1e-9 * Math.max(1, Math.abs(v))) d++;
    }
  const last = bars.length ? bars[bars.length - 1].close : 1;
  return Math.max(d, last >= 1 ? 2 : 4);
}

// ---------------------------------------------------------------------------------------------
// Timeframes
// ---------------------------------------------------------------------------------------------
const UNIT_SECONDS = { s: 1, m: 60, h: 3600, D: DAY, W: 7 * DAY, M: 30 * DAY };
function tfSeconds(tf) {
  const m = /^(\d*)([smhDWM])$/.exec(String(tf || ''));
  return m ? Number(m[1] || 1) * UNIT_SECONDS[m[2]] : NAN;
}
// The typical gap between bars, in seconds. Weekend gaps do not count (the median is used).
function medianStep(bars) {
  if (bars.length < 2) return DAY;
  const gaps = [];
  const stride = Math.max(1, Math.floor((bars.length - 1) / 300));
  for (let i = stride; i < bars.length; i += stride) gaps.push(bars[i].time - bars[i - stride].time);
  gaps.sort((a, b) => a - b);
  return (gaps[Math.floor(gaps.length / 2)] || DAY) / stride;
}
function tfFromSeconds(s) {
  if (s < 60) return `${Math.round(s)}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < DAY) return `${Math.round(s / 3600)}h`;
  if (s >= 27 * DAY) return `${Math.max(1, Math.round(s / (30 * DAY)))}M`;
  if (s >= 6 * DAY) return `${Math.max(1, Math.round(s / (7 * DAY)))}W`;
  return `${Math.max(1, Math.round(s / DAY))}D`;
}
// The label of Pine's inf_formatTimeframeLabel: "4h", "15m", "1D", "1W".
function tfLabel(tf) {
  const m = /^(\d*)([smhDWM])$/.exec(String(tf || ''));
  if (!m) return String(tf || '');
  let n = Number(m[1] || 1),
    unit = m[2];
  if (unit === 'm' && n >= 60) {
    n /= 60;
    unit = 'h';
  }
  return `${n}${unit}`;
}

// ---------------------------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------------------------
const bool = (key, label, d, group, extra = {}) => ({ key, label, type: 'bool', default: d, group, ...extra });
const int = (key, label, d, group, extra = {}) => ({ key, label, type: 'int', default: d, group, legend: false, ...extra });
const num = (key, label, d, group, extra = {}) => ({ key, label, type: 'float', default: d, group, legend: false, ...extra });
const hue = (key, label, d, group, extra = {}) => ({ key, label, type: 'color', default: d, group, ...extra });
const pick = (key, label, d, options, group, extra = {}) => ({ key, label, type: 'select', default: d, options, group, legend: false, ...extra });
const words = (key, label, d, group, extra = {}) => ({ key, label, type: 'text', default: d, group, legend: false, ...extra });

const ALL_SIZES = ['tiny', 'small', 'normal', 'large', 'huge'];
const FIB_ENTRY = ['1.0', '0.786', '0.618', '0.5', '0.382', '0.236', '0.0'];
const FIB_EXT = ['1.272', '1.382', '1.5', '1.618', '1.764', '2.0', '2.272', '2.618'];
const PLACES = ['top_right', 'bottom_right', 'top_left', 'bottom_left'];
const COCKPIT_PLACES = { 'Top Left': 'top_left', 'Top Right': 'top_right', 'Center Left': 'middle_left', 'Center Right': 'middle_right', 'Bottom Left': 'bottom_left', 'Bottom Right': 'bottom_right' };

// The seven EMAs: [number, length, colour].
const EMAS = [[1, 8, C.red], [2, 13, C.orange], [3, 21, C.yellow], [4, 34, C.green], [5, 55, C.aqua], [6, 89, C.blue], [7, 144, C.purple]];

const emaInputs = EMAS.flatMap(([k, len, color]) => {
  const group = `EMA ${k}`, inline = `ema${k}`;
  return [
    bool(`ema${k}Show`, `Show EMA ${k}`, true, group, { inline }),
    int(`ema${k}Len`, `EMA ${k} Length`, len, group, { inline, min: 1 }),
    hue(`ema${k}Col`, `EMA ${k} Color`, color, group, { inline }),
  ];
});

// The key-level groups: [prefix, group name, [open, range, mid] labels and defaults, colour].
const klGroup = (pre, group, rows, color, shortLabel = 'ShortHand') => [
  ...rows.map(([key, label, d]) => bool(`${pre}${key}`, label, d, group, { inline: pre })),
  bool(`${pre}Short`, shortLabel, false, group, { inline: `${pre}sh` }),
  hue(`${pre}Color`, 'Colour', color, group, { inline: `${pre}sh` }),
];

const INPUTS = [
  // ---- Master switches
  bool('enableAtrEma', 'Enable ATR/EMA Overlay', true, 'Master Switches'),
  bool('enableRsi', 'Enable RSI Heatmap', true, 'Master Switches'),
  bool('enableVolSurge', 'Enable Volume Surge Highlighter', true, 'Master Switches'),
  bool('enablePivot', 'Enable Structure Pivot', true, 'Master Switches'),
  bool('enableStochRsi', 'Enable Stochastic RSI', true, 'Master Switches'),
  bool('enableDarvas', 'Enable Darvas Lines/Box', true, 'Master Switches'),
  bool('enableChartInfo', 'Enable Chart Info & Signature', true, 'Master Switches'),
  bool('enableKeyLevels', 'Enable Key Levels', true, 'Master Switches'),
  bool('enableCockpit', 'Enable 21EMA Cockpit', true, 'Master Switches'),
  bool('enableConfluence', 'Enable Confluence Buy/Sell Signals', true, 'Master Switches'),
  bool('enableSignal3', 'Enable ATR/RSI/StochRSI Scored Signals', true, 'Master Switches'),

  pick('phoneView', 'On phones show', 'Compact', ['Compact', 'Full'], 'Phone', { tooltip: 'Compact: one small table, short key-level names and fewer price tags. Computers always show everything.' }),

  // ---- 1 ATR / EMA
  int('ma50Length', 'MA 50 Length', 50, 'ATR/MA Settings', { min: 1 }),
  int('ma20Length', 'SMA 20 Length', 20, 'ATR/MA Settings', { min: 1 }),
  int('atrLength', 'ATR Length', 14, 'ATR/MA Settings', { min: 1 }),
  num('yellowThreshold', 'Yellow Dot Threshold (Lower)', 5.0, 'ATR/MA Settings'),
  num('purpleThreshold', 'Purple Dot Threshold (Higher)', 8.0, 'ATR/MA Settings'),
  ...emaInputs,

  // ---- 2 RSI heatmap
  int('maxActiveLevels', 'Max Active Levels & Labels', 5, 'RSI Core Settings', { min: 1, tooltip: 'Maximum number of active lines and labels allowed on the price chart simultaneously before old ones are removed on the last bar.' }),
  { ...int('rsiLength', 'RSI Length', 14, 'RSI Core Settings', { min: 1, tooltip: 'RSI Line Length.' }), legend: true },
  int('sigLength', 'Signal Line Length', 14, 'RSI Core Settings', { min: 1, tooltip: 'The smoothing period used to calculate the RSI Signal Line.' }),
  hue('sigColor', 'Signal Line Color', C.orange, 'RSI Core Settings', { tooltip: 'The color used to display the RSI Signal Line.' }),
  hue('bullBaseColor', 'Bullish Base Color', '#04c370', 'RSI Color Theme', { tooltip: 'The intense color used when RSI is heavily oversold.' }),
  hue('bearBaseColor', 'Bearish Base Color', '#ff0000', 'RSI Color Theme', { tooltip: 'The intense color used when RSI is heavily overbought.' }),
  bool('showTable', 'Show Dashboard Table', true, 'RSI Dashboard Settings', { tooltip: 'Toggle the visibility of the closest levels dashboard.' }),
  pick('tablePos', 'Table Position', 'top_right', PLACES, 'RSI Dashboard Settings'),

  // ---- 3 Volume surge
  int('volLength', 'Average Volume Length', 30, 'Volume Surge Settings', { min: 1 }),
  num('surgeMult', 'Surge Multiplier Threshold', 1.5, 'Volume Surge Settings', { step: 0.1 }),
  hue('surgeUpColor', 'Up Day Surge Color', C.green, 'Volume Surge Colors'),
  hue('surgeDownColor', 'Down Day Surge Color', C.red, 'Volume Surge Colors'),
  int('surgeBgTransp', 'Background Transparency (0=solid, 100=invisible)', 85, 'Volume Surge Colors', { min: 0, max: 100 }),
  int('surgeBoxTransp', 'Label Box Transparency (0=solid, 100=invisible)', 10, 'Volume Surge Colors', { min: 0, max: 100 }),
  hue('surgeTextColor', 'Label Text Color', C.white, 'Volume Surge Colors'),

  // ---- 4 Structure pivot
  int('pvMinLen', 'Min Length', 2, 'Pivot: Calculation', { min: 1 }),
  int('pvMaxLen', 'Max Length', 5, 'Pivot: Calculation', { min: 2 }),
  pick('pvPriority', 'Priority Mode', 'Tightest Structure', ['Tightest Structure', 'Longest Length', 'Shortest Length'], 'Pivot: Calculation'),
  pick('pvFibFirst', '1st Pivot Level', '0.618', FIB_ENTRY, 'Pivot: Fibonacci & Stop Settings', { tooltip: 'Fibonacci ratio between HL and 2nd Pivot. This level becomes the 1st Pivot (entry).' }),
  pick('pvFibTp1', 'TP1 Fib Extension', '1.764', FIB_EXT, 'Pivot: Fibonacci & Stop Settings', { tooltip: 'Fibonacci extension from HL. TP1 = HL + (2nd Pivot - HL) x this value.' }),
  pick('pvFibTp2', 'TP2 Fib Extension', '2.618', FIB_EXT, 'Pivot: Fibonacci & Stop Settings', { tooltip: 'Fibonacci extension from HL. TP2 = HL + (2nd Pivot - HL) x this value.' }),
  pick('pvMaType', 'MA Type for Stop', 'EMA', ['EMA', 'SMA'], 'Pivot: Fibonacci & Stop Settings', { tooltip: 'Moving average type used to trail the Stop and Fail check.' }),
  int('pvMaLen', 'MA Length for Stop', 21, 'Pivot: Fibonacci & Stop Settings', { min: 2, tooltip: 'Phase 1 / Phase 3 stop trails MA of selected source.' }),
  pick('pvMaSrc', 'MA Source for Stop', 'Low', ['Low', 'Close', 'High'], 'Pivot: Fibonacci & Stop Settings', { tooltip: 'Source used for the MA that trails the Stop and Fail check. Low = most conservative, High = tightest.' }),
  bool('pvShowLabels', 'Show LL/HL Labels', true, 'Pivot: Visibility Settings'),
  bool('pvShowTrend', 'Show Structure Line', true, 'Pivot: Visibility Settings'),
  bool('pvShowPLine', 'Show 2nd Pivot Line', true, 'Pivot: Visibility Settings'),
  bool('pvShowFirst', 'Show 1st Pivot Line', true, 'Pivot: Visibility Settings'),
  bool('pvShowStop', 'Show Stop Loss (MA or 1st Pivot)', true, 'Pivot: Visibility Settings'),
  bool('pvShowTp1', 'Show TP1', true, 'Pivot: Visibility Settings'),
  bool('pvShowTp2', 'Show TP2', true, 'Pivot: Visibility Settings'),
  bool('pvShowCounter', 'Show Counter Trend', true, 'Pivot: Visibility Settings'),
  bool('pvLockCounter', 'Lock Counter Line on Break', true, 'Pivot: Visibility Settings'),
  bool('pvShowHistory', 'Show Pivot History', true, 'Pivot: History Settings'),
  bool('pvShowPriceHistory', 'Show Price History (on History Lines)', false, 'Pivot: History Settings'),
  bool('pvShowLabelHistory', 'Show Label History', false, 'Pivot: History Settings'),
  bool('pvLimitHistory', 'Limit History by Bars', true, 'Pivot: History Settings'),
  int('pvHistBars', 'Max History Bars', 100, 'Pivot: History Settings', { min: 10, max: 5000 }),
  pick('pvTextSize', 'Text Size', 'small', SIZES, 'Pivot: Style Settings'),
  hue('pvColLong', 'Structure Color', '#b8b8b8', 'Pivot: Style Settings'),
  hue('pvColFirst', '1st Pivot Color', C.yellow, 'Pivot: Style Settings'),
  hue('pvColStop', 'Stop Loss Color', '#ff5050', 'Pivot: Style Settings'),
  hue('pvColTarget', 'Target Color', '#b8b8b8', 'Pivot: Style Settings'),
  hue('pvColCounter', 'Counter Trend Color', '#b8b8b8', 'Pivot: Style Settings'),
  int('pvWidth', 'Line Width', 1, 'Pivot: Style Settings', { min: 1 }),
  pick('pvStyleTrend', 'Structure Line Style', 'dashed', STYLES, 'Pivot: Style Settings'),
  pick('pvStylePivot', '2nd Pivot Line Style', 'solid', STYLES, 'Pivot: Style Settings'),
  pick('pvStyleFirst', '1st Pivot Line Style', 'dashed', STYLES, 'Pivot: Style Settings'),
  pick('pvStyleStop', 'Stop Loss Line Style', 'dotted', STYLES, 'Pivot: Style Settings'),
  pick('pvStyleTarget', 'Target Line Style', 'dashed', STYLES, 'Pivot: Style Settings'),
  pick('pvStyleCounter', 'Counter Line Style', 'dashed', STYLES, 'Pivot: Style Settings'),
  hue('pvColHist', 'History Color', C.gray, 'Pivot: Style Settings'),
  int('pvWidthHist', 'History Pivot Width', 1, 'Pivot: Style Settings', { min: 1 }),
  pick('pvStyleHist', 'History Pivot Style', 'dotted', STYLES, 'Pivot: Style Settings'),

  // ---- 5 Stochastic RSI
  int('srsiK', 'K', 3, 'Stoch RSI Settings', { min: 1 }),
  int('srsiD', 'D', 3, 'Stoch RSI Settings', { min: 1 }),
  int('srsiRsiLen', 'RSI Length', 14, 'Stoch RSI Settings', { min: 1 }),
  int('srsiStochLen', 'Stochastic Length', 14, 'Stoch RSI Settings', { min: 1 }),
  { key: 'source', label: 'RSI Source', type: 'source', default: 'close', group: 'Stoch RSI Settings' },

  // ---- 6 Darvas
  pick('drvLineSource', 'Line Source', 'Wicks', ['Wicks', 'Body'], 'Darvas: Base Settings', { tooltip: 'Defines the high/low reference for the lines (Wicks or Body).' }),
  int('drvRangeLen', 'Bars to Define Range', 10, 'Darvas: Base Settings', { min: 1 }),
  int('drvCooldown', 'Cooldown Bars After Breakout', 13, 'Darvas: Base Settings', { min: 1 }),
  pick('drvMode', 'Display Mode', 'Lines', ['Lines', 'Box'], 'Darvas: Base Settings'),
  pick('drvLineStyle', 'Style', 'Solid', ['Solid', 'Dotted', 'Dashed'], 'Darvas: Line Style'),
  int('drvWidth', 'Width', 1, 'Darvas: Line Style', { min: 1 }),
  hue('drvWaitUp', 'Upper Waiting Line Color', C.gray, 'Darvas: Waiting Line Color'),
  hue('drvWaitDn', 'Lower Waiting Line Color', C.gray, 'Darvas: Waiting Line Color'),
  hue('drvUpColor', 'Upper Line Color', C.green, 'Darvas: Line Color'),
  hue('drvDnColor', 'Lower Line Color', C.red, 'Darvas: Line Color'),
  hue('drvBullBorder', 'Border Color', C.green, 'Darvas: Bullish Box Color', { tooltip: 'Drawn 20% see-through, like the original.' }),
  hue('drvBullBg', 'Background Color', C.green, 'Darvas: Bullish Box Color', { tooltip: 'Drawn 85% see-through, like the original.' }),
  hue('drvBearBorder', 'Border Color', C.red, 'Darvas: Bearish Box Color', { tooltip: 'Drawn 20% see-through, like the original.' }),
  hue('drvBearBg', 'Background Color', C.red, 'Darvas: Bearish Box Color', { tooltip: 'Drawn 85% see-through, like the original.' }),
  bool('drvShowHL', 'Show High/Low Price Labels (At Start)', true, 'Darvas: Price Label Settings'),
  bool('drvShowPeriod', 'Show Box Period (Number)', true, 'Darvas: Price Label Settings', { tooltip: 'If checked, displays the number of bars the box lasted next to the price.' }),
  hue('drvPriceColor', 'Price Label Color', C.white, 'Darvas: Price Label Settings'),
  pick('drvPriceSize', 'Price Label Size', 'small', ALL_SIZES, 'Darvas: Price Label Settings'),
  num('drvOffset', 'Price Label Offset', 1.0, 'Darvas: Price Label Settings', { step: 0.1, tooltip: 'Offset distance for labels from the line, based on ATR.' }),
  bool('drvShowProgress', 'Show Progress Labels', true, 'Darvas: Progress Label Settings'),
  hue('drvProgressBg', 'Background Color', C.gray, 'Darvas: Progress Label Settings', { tooltip: 'Drawn 80% see-through, like the original.' }),
  hue('drvProgressText', 'Text Color', '#000000', 'Darvas: Progress Label Settings', { tooltip: 'Black text follows the app theme so it can be read on a dark chart.' }),
  int('drvAtrLen', 'ATR: Length', 14, 'Darvas: ATR Settings', { min: 1 }),
  num('drvMaxAtr', 'Max Box Height', 3.0, 'Darvas: ATR Settings', { step: 0.1 }),
  bool('drvShowRetest', 'Show Retest Check', true, 'Darvas: Retest Settings'),
  int('drvRetestBars', 'Retest Lookback Bars (Phase 3)', 20, 'Darvas: Retest Settings', { min: 1, tooltip: 'Max bars to check for retest during the cooldown phase.' }),
  num('drvRetestGap', 'Max Gap for Retest (%)', 1.0, 'Darvas: Retest Settings', { min: 0, step: 0.001, tooltip: 'Max percentage distance from the line to consider a retest (1.0% default for swing/pos trading).' }),
  hue('drvRetestColor', 'Retest Line Color', C.blue, 'Darvas: Retest Settings'),

  // ---- 7 Chart info
  bool('ciMarketTable', 'Display Market Info Table', true, 'Chart Info: Market Info Table'),
  pick('ciVertical', 'Vertical Position', 'top', ['top', 'middle', 'bottom'], 'Chart Info: Market Info Table', { inline: 'MTV' }),
  pick('ciHorizontal', 'Horizontal Position', 'right', ['left', 'center', 'right'], 'Chart Info: Market Info Table', { inline: 'MTV' }),
  bool('ciShowExchange', 'Display Exchange', true, 'Chart Info: Exchange - Market Info Table'),
  bool('ciExchangeTop', 'Place Exchange at Top', false, 'Chart Info: Exchange - Market Info Table'),
  hue('ciExchangeColor', 'Text Color', C.white, 'Chart Info: Exchange - Market Info Table', { tooltip: 'Drawn 53% see-through, like the original.' }),
  words('ciDelimiter', 'Pair Delimiter', '/', 'Chart Info: Pair - Market Info Table'),
  hue('ciPairColor', 'Text Color', C.white, 'Chart Info: Pair - Market Info Table', { tooltip: 'Drawn 53% see-through, like the original.' }),
  bool('ciShowTimeframe', 'Display Timeframe', true, 'Chart Info: Timeframe - Market Info Table'),
  bool('ciShowDate', 'Display Date', true, 'Chart Info: Date - Market Info Table'),
  hue('ciDateColor', 'Text Color', C.white, 'Chart Info: Date - Market Info Table', { tooltip: 'Drawn 53% see-through, like the original.' }),
  bool('ciShowSig', 'Display Signature Below Date', false, 'Chart Info: Signature - Market Info Table'),
  words('ciSigText', 'Text', 'Signature', 'Chart Info: Signature - Market Info Table'),
  hue('ciSigColor', 'Text Color', C.white, 'Chart Info: Signature - Market Info Table', { tooltip: 'Drawn 53% see-through, like the original.' }),
  bool('ciSigSpacing', 'Add Spacing Before', true, 'Chart Info: Signature - Market Info Table'),
  bool('ciSigTable', 'Display Signature Table', false, 'Chart Info: Signature Table'),
  pick('ciSigVertical', 'Vertical Position', 'bottom', ['top', 'middle', 'bottom'], 'Chart Info: Signature Table', { inline: 'STV' }),
  pick('ciSigHorizontal', 'Horizontal Position', 'right', ['left', 'center', 'right'], 'Chart Info: Signature Table', { inline: 'STV' }),
  bool('ciLine1Show', 'Display Line 1', true, 'Chart Info: Line 1 - Signature Table'),
  words('ciLine1Text', 'Text', 'Signature Line 1', 'Chart Info: Line 1 - Signature Table'),
  hue('ciLine1Color', 'Text Color', C.white, 'Chart Info: Line 1 - Signature Table', { tooltip: 'Drawn 53% see-through, like the original.' }),
  bool('ciLine1Space', 'Add Spacing After', true, 'Chart Info: Line 1 - Signature Table'),
  bool('ciLine2Show', 'Display Line 2', true, 'Chart Info: Line 2 - Signature Table'),
  words('ciLine2Text', 'Text', 'Signature Line 2', 'Chart Info: Line 2 - Signature Table'),
  hue('ciLine2Color', 'Text Color', C.white, 'Chart Info: Line 2 - Signature Table', { tooltip: 'Drawn 53% see-through, like the original.' }),
  bool('ciLine2Space', 'Add Spacing After', false, 'Chart Info: Line 2 - Signature Table'),
  bool('ciLine3Show', 'Display Line 3', true, 'Chart Info: Line 3 - Signature Table'),
  words('ciLine3Text', 'Text', 'Signature Line 3', 'Chart Info: Line 3 - Signature Table'),
  hue('ciLine3Color', 'Text Color', C.white, 'Chart Info: Line 3 - Signature Table', { tooltip: 'Drawn 53% see-through, like the original.' }),

  // ---- 8 Key levels
  pick('klStyle', 'Display Style', 'Standard', ['Standard', 'Right Anchored'], 'Key Levels: General', { inline: 'Display' }),
  bool('klMerge', 'Merge Levels?', true, 'Key Levels: General', { inline: 'Display' }),
  int('klDistance', 'Distance', 30, 'Key Levels: General', { inline: 'Dist', min: 5, max: 500 }),
  int('klAnchor', 'Anchor Distance', 250, 'Key Levels: General', { inline: 'Dist', min: 5, max: 500 }),
  pick('klLabelSize', 'Text Size', 'Medium', ['Small', 'Medium', 'Large'], 'Key Levels: General'),
  pick('klLineSize', 'Line Width', 'Small', ['Small', 'Medium', 'Large'], 'Key Levels: General', { inline: 'Line' }),
  pick('klLineStyle', 'Line Style', 'Solid', ['Solid', 'Dashed', 'Dotted'], 'Key Levels: General', { inline: 'Line' }),
  bool('klGlobalShort', 'Global Text ShortHand', false, 'Key Levels: General', { tooltip: 'Enable for shorthand text on all text' }),
  bool('klGlobalColoring', 'Global Coloring', false, 'Key Levels: General', { inline: 'GC', tooltip: 'Enable for all color controls via one color' }),
  hue('klGlobalColor', 'Global colour', C.white, 'Key Levels: General', { inline: 'GC' }),
  ...klGroup('klIntra', 'Key Levels: 4H', [['Open', 'Open', false], ['Range', 'Prev H/L', false], ['Mid', 'Prev Mid', false]], C.orange),
  ...klGroup('klDaily', 'Key Levels: Daily', [['Open', 'Open', true], ['Range', 'Prev H/L', false], ['Mid', 'Prev Mid', false]], '#08bcd4'),
  ...klGroup('klMonday', 'Key Levels: Monday Range', [['Range', 'Range', true], ['Mid', 'Mid', true]], C.white),
  ...klGroup('klWeekly', 'Key Levels: Weekly', [['Open', 'Open', true], ['Range', 'Prev H/L', true], ['Mid', 'Prev Mid', true]], '#fffcbc'),
  ...klGroup('klMonthly', 'Key Levels: Monthly', [['Open', 'Open', true], ['Range', 'Prev H/L', true], ['Mid', 'Prev Mid', true]], '#08d48c'),
  ...klGroup('klQuarterly', 'Key Levels: Quarterly', [['Open', 'Open', true], ['Range', 'Prev H/L', false], ['Mid', 'Prev Mid', true]], C.red),
  ...klGroup('klYearly', 'Key Levels: Yearly', [['Open', 'Open', true], ['Range', 'Current H/L', false], ['Mid', 'Mid', true]], C.red),
  bool('klLondon', 'London Range', false, 'Key Levels: FX Sessions', { inline: 'FX' }),
  bool('klUS', 'New York Range', false, 'Key Levels: FX Sessions', { inline: 'FX' }),
  bool('klAsia', 'Asia Range', false, 'Key Levels: FX Sessions', { inline: 'FX' }),
  bool('klSessionShort', 'ShortHand', false, 'Key Levels: FX Sessions', { inline: 'FXColor' }),
  hue('klLondonColor', 'London colour', C.white, 'Key Levels: FX Sessions', { inline: 'FXColor' }),
  hue('klUSColor', 'New York colour', C.white, 'Key Levels: FX Sessions', { inline: 'FXColor' }),
  hue('klAsiaColor', 'Asia colour', C.white, 'Key Levels: FX Sessions', { inline: 'FXColor' }),
  words('klLondonSession', 'London Session', '0800-1600', 'Key Levels: FX Sessions', { tooltip: 'Hours as HHMM-HHMM, in UTC (like the original for crypto).' }),
  words('klUSSession', 'New York Session', '1400-2100', 'Key Levels: FX Sessions', { tooltip: 'Hours as HHMM-HHMM, in UTC.' }),
  words('klAsiaSession', 'Tokyo Session', '0000-0900', 'Key Levels: FX Sessions', { tooltip: 'Hours as HHMM-HHMM, in UTC.' }),

  // ---- 9 Cockpit
  bool('cpEmptyTop', 'Add an empty row above', true, 'Core Stats: Table Settings'),
  int('cpEmptyBelow', 'Add empty rows under', 0, 'Core Stats: Table Settings', { min: 0, max: 10 }),
  bool('cpRightPad', 'Add Right Padding Column', true, 'Core Stats: Table Settings'),
  hue('cpTextColor', 'Text Color', '#ffcc80', 'Core Stats: Table Settings'),
  pick('cpPosition', 'Table Position', 'Top Right', Object.keys(COCKPIT_PLACES), 'Core Stats: Table Settings'),
  num('cpZoneMin', 'Zone Min (ATR)', -0.5, 'Core Stats: Sniper Logic', { step: 0.1 }),
  num('cpZoneMax', 'Zone Max (ATR)', 1.0, 'Core Stats: Sniper Logic', { step: 0.1 }),
  num('cpSma50Max', '50SMA Max Dist (ATR)', 3.0, 'Core Stats: Sniper Logic', { step: 0.1 }),
  hue('cp21Ok', 'ATR 21EMA OK', '#00ff00', 'Core Stats: Zone Colors'),
  hue('cp21Ng', 'ATR 21EMA NG', C.red, 'Core Stats: Zone Colors'),
  hue('cp10wOk', 'ATR 10WMA OK', '#00ff00', 'Core Stats: Zone Colors'),
  hue('cp10wNg', 'ATR 10WMA NG', C.red, 'Core Stats: Zone Colors'),
  hue('cp50Ok', 'ATR 50SMA OK', '#00ff00', 'Core Stats: Zone Colors'),
  hue('cp50Ng', 'ATR 50SMA NG', C.red, 'Core Stats: Zone Colors'),
  hue('cpLowSafe', 'Price > Low', '#00ff00', 'Core Stats: 21EMA Low Colors'),
  hue('cpLowStop', 'Price < Low', C.red, 'Core Stats: 21EMA Low Colors'),
  num('cpPctGood', 'Good % (<=)', 5.0, 'Core Stats: 21EMA Low %', { step: 0.5 }),
  num('cpPctWarn', 'Warn % (<=)', 8.0, 'Core Stats: 21EMA Low %', { step: 0.5 }),
  hue('cpPctGoodColor', 'Good (<5%)', '#00ff00', 'Core Stats: 21EMA Low %'),
  hue('cpPctWarnColor', 'Warn (5-8%)', '#fff59d', 'Core Stats: 21EMA Low %'),
  hue('cpPctBadColor', 'Bad (>8%)', C.red, 'Core Stats: 21EMA Low %'),
  hue('cpPctMinusColor', 'Minus (<0%)', C.red, 'Core Stats: 21EMA Low %'),
  hue('cp3wtYes', '3WT Active (Yes)', '#00ff00', 'Core Stats: 3-Weeks Tight'),
  hue('cp3wtNo', '3WT Inactive (No)', '#ffcc80', 'Core Stats: 3-Weeks Tight'),
  num('cpAdrMin', 'ADR% Min', 3.5, 'Core Stats: ADR%', { step: 0.1 }),
  num('cpAdrMax', 'ADR% Max', 8.0, 'Core Stats: ADR%', { step: 0.1 }),
  hue('cpAdrOk', 'ADR% OK', '#00ff00', 'Core Stats: ADR%'),
  hue('cpAdrNg', 'ADR% NG', C.red, 'Core Stats: ADR%'),
  bool('cpShowAdr', 'Show ADR%', true, 'Core Stats: Toggles'),
  bool('cpShowZone21', 'Show ATR 21EMA', true, 'Core Stats: Toggles'),
  bool('cpShowZone10w', 'Show ATR 10WMA', true, 'Core Stats: Toggles'),
  bool('cpShowZone50', 'Show ATR 50SMA', true, 'Core Stats: Toggles'),
  bool('cpShowLow', 'Show 21EMA Low', true, 'Core Stats: Toggles'),
  bool('cpShowLowPct', 'Show 21EMA Low %', true, 'Core Stats: Toggles'),
  bool('cpShow3wt', 'Show 3-Weeks Tight', true, 'Core Stats: Toggles'),
  bool('cpShowAtrx', 'Show ATR% 50SMA', true, 'Core Stats: Toggles'),
  bool('cpShowIpo', 'Show IPO Timer', true, 'Core Stats: Toggles'),
  int('cpAdrLen', 'ADR% Length', 20, 'Core Stats: Parameters', { min: 1 }),
  int('cpAtrLen', 'ATR Length', 14, 'Core Stats: Parameters', { min: 1 }),
  num('cp3wtThreshold', '3WT Threshold (%)', 1.5, 'Core Stats: Parameters', { step: 0.1 }),
  bool('cpShowDots', 'Show ATR× dots (≥7×)', true, 'Core Stats: ATRx Dots'),
  num('cpLvl7', 'ATRx 7× level', 7.0, 'Core Stats: ATRx Dots', { step: 0.1, inline: 'atrx7_11' }),
  num('cpLvl8', 'ATRx 8× level', 8.0, 'Core Stats: ATRx Dots', { step: 0.1, inline: 'atrx7_11' }),
  num('cpLvl9', 'ATRx 9× level', 9.0, 'Core Stats: ATRx Dots', { step: 0.1, inline: 'atrx7_11' }),
  num('cpLvl10', 'ATRx 10× level', 10.0, 'Core Stats: ATRx Dots', { step: 0.1, inline: 'atrx7_11' }),
  num('cpLvl11', 'ATRx 11× level', 11.0, 'Core Stats: ATRx Dots', { step: 0.1, inline: 'atrx7_11' }),
  bool('cpShow3wtMark', 'Show 3WT dot on chart', true, 'Core Stats: ATRx Dots'),

  // ---- 10 Confluence engine
  num('cfTolerance', 'Proximity Tolerance (x ATR)', 0.5, 'Confluence: Settings', { min: 0.1, step: 0.1, tooltip: "How close price must be to a support/resistance level (in multiples of the ATR/EMA section's ATR) to count as 'at' that level." }),
  int('cfMinScore', 'Minimum Confluence Score to Show Signal', 5, 'Confluence: Settings', { min: 1, max: 8, tooltip: 'Only print a signal when at least this many of the 8 factors agree. Higher = fewer, stronger signals.' }),
  int('cfCooldown', 'Cooldown Between Signals (bars)', 10, 'Confluence: Settings', { min: 0, tooltip: "Minimum bars that must pass after a signal before another one (of either direction) can fire. Raise this if you're getting too many signals in choppy conditions." }),
  num('cfRsiOs', 'RSI Oversold Level', 30.0, 'Confluence: Settings'),
  num('cfRsiOb', 'RSI Overbought Level', 70.0, 'Confluence: Settings'),
  num('cfSrsiOs', 'Stoch RSI Oversold Level', 20.0, 'Confluence: Settings'),
  num('cfSrsiOb', 'Stoch RSI Overbought Level', 80.0, 'Confluence: Settings'),
  int('cfEmaLen', 'Trend EMA Length', 200, 'Confluence: Settings', { min: 1, tooltip: "Dedicated EMA used only for the confluence engine's trend-context factor, independent of the 7 EMAs in the ATR/EMA Overlay section." }),
  bool('cfShowLabels', 'Show Signal Labels', true, 'Confluence: Style'),
  hue('cfBuyColor', 'Buy Label Color', C.lime, 'Confluence: Style'),
  hue('cfSellColor', 'Sell Label Color', C.red, 'Confluence: Style'),
  pick('cfLabelSize', 'Label Size', 'small', SIZES, 'Confluence: Style'),

  // ---- 11 Scored engine
  num('s3AtrThreshold', 'ATR Extension Threshold (× ATR)', 5.0, 'Signal Engine 2 (ATR/RSI/Stoch): Settings', { min: 0.1, step: 0.1, tooltip: 'How many ATRs price must be stretched from the 50MA to count as extended.' }),
  num('s3RsiOs', 'RSI Oversold Level', 30.0, 'Signal Engine 2 (ATR/RSI/Stoch): Settings', { min: 0, max: 100 }),
  num('s3RsiOb', 'RSI Overbought Level', 70.0, 'Signal Engine 2 (ATR/RSI/Stoch): Settings', { min: 0, max: 100 }),
  num('s3SrsiOs', 'Stoch RSI Oversold Level', 20.0, 'Signal Engine 2 (ATR/RSI/Stoch): Settings', { min: 0, max: 100 }),
  num('s3SrsiOb', 'Stoch RSI Overbought Level', 80.0, 'Signal Engine 2 (ATR/RSI/Stoch): Settings', { min: 0, max: 100 }),
  int('s3MinScore', 'Minimum Score to Trigger (1-3)', 3, 'Signal Engine 2 (ATR/RSI/Stoch): Settings', { min: 1, max: 3, tooltip: '3 = all factors must agree (Grade A only). 2 = two of three. 1 = any single factor.' }),
  int('s3Cooldown', 'Cooldown Between Signals (bars)', 5, 'Signal Engine 2 (ATR/RSI/Stoch): Settings', { min: 0 }),
  bool('s3ShowLabels', 'Show Signal Labels', true, 'Signal Engine 2 (ATR/RSI/Stoch): Style'),
  hue('s3BuyColor', 'Buy Label Base Color', C.lime, 'Signal Engine 2 (ATR/RSI/Stoch): Style'),
  hue('s3SellColor', 'Sell Label Base Color', C.red, 'Signal Engine 2 (ATR/RSI/Stoch): Style'),
  pick('s3LabelSize', 'Label Size', 'small', SIZES, 'Signal Engine 2 (ATR/RSI/Stoch): Style'),
];

const DEFAULTS = Object.fromEntries(INPUTS.map((i) => [i.key, i.default]));
// The settings with a default for anything missing (older saved charts, tests, alerts).
const settingsOf = (p) => {
  const q = { ...DEFAULTS };
  for (const k in p || {}) if (p[k] !== undefined && p[k] !== null) q[k] = p[k];
  return q;
};
const atLeast1 = (v, d) => Math.max(1, Math.floor(Number(v)) || d);

// ---------------------------------------------------------------------------------------------
// Outputs
// ---------------------------------------------------------------------------------------------
const OUTPUTS = [
  { key: 'rsiLine', label: 'RSI (Gradiented)', color: '#04c370', lineWidth: 2 },
  { key: 'rsiSignal', label: 'Signal', color: C.orange },
  { key: 'srsiK', label: 'Stoch RSI K', color: '#2962ff' },
  { key: 'srsiD', label: 'Stoch RSI D', color: '#ff6d00' },
  { key: 'srsiUpper', label: 'Stoch RSI Upper Band', color: C.gray },
  { key: 'srsiLower', label: 'Stoch RSI Lower Band', color: C.gray },
  { key: 'midLine', label: 'Middle Line', color: C.gray },
  { key: 'sma20', label: '20 SMA', color: C.blue, lineWidth: 1, overlay: true },
  ...EMAS.map(([k, , color]) => ({ key: `ema${k}`, label: `EMA ${k}`, color, lineWidth: 1, overlay: true })),
  // Signals: markers on the chart and alert conditions.
  { key: 'dotPurple', label: '>8x ATR Dot', color: C.purple, signal: true },
  { key: 'dotYellow', label: '>5x ATR Dot', color: C.yellow, signal: true },
  { key: 'dotPurpleDown', label: '<-8x ATR Dot', color: C.purple, signal: true },
  { key: 'dotYellowDown', label: '<-5x ATR Dot', color: C.yellow, signal: true },
  { key: 'mainOverbought', label: 'Main Chart Overbought', color: '#ff0000', signal: true },
  { key: 'mainOversold', label: 'Main Chart Oversold', color: '#04c370', signal: true },
  { key: 'atrx11', label: 'ATR% >=11', color: '#d72323', signal: true },
  { key: 'atrx10', label: 'ATR% >=10', color: '#e35044', signal: true },
  { key: 'atrx9', label: 'ATR% >= 9', color: '#e87d60', signal: true },
  { key: 'atrx8', label: 'ATR% >= 8', color: '#f1a06b', signal: true },
  { key: 'atrx7', label: 'ATR% >= 7', color: '#f3c47a', signal: true },
  { key: 'pv1st', label: '1st Pivot Break', signal: true },
  { key: 'pv2nd', label: '2nd Pivot Break', signal: true },
  { key: 'pvTp1', label: 'TP1 Hit', signal: true },
  { key: 'pvTp2', label: 'TP2 Hit', signal: true },
  { key: 'pvStop', label: 'Stop Hit', signal: true },
  { key: 'pvLL', label: 'Lower Low Break', signal: true },
  { key: 'pvCounter', label: 'Counter Trend Break', signal: true },
  { key: 'dvAny', label: 'Darvas: ANY EVENT (Consolidated)', signal: true },
  { key: 'dvUp', label: 'Darvas: BULLISH BREAKOUT (Individual)', signal: true },
  { key: 'dvDown', label: 'Darvas: BEARISH BREAKOUT (Individual)', signal: true },
  { key: 'dvRetest', label: 'Darvas: RETEST CONFIRMED (Individual)', signal: true },
  { key: 'cfBuy', label: 'Confluence: BUY Signal', signal: true },
  { key: 'cfSell', label: 'Confluence: SELL Signal', signal: true },
  { key: 's3Buy', label: 'Signal Engine 2: BUY', signal: true },
  { key: 's3Sell', label: 'Signal Engine 2: SELL', signal: true },
];

// ---------------------------------------------------------------------------------------------
// Drawings: Pine's line.new / label.new / box.new, with Pine's own delete and 500-object limit
// ---------------------------------------------------------------------------------------------
// Each part sets `rank` for its own objects. When there are more than 500 of a kind, the newest win.
function makeRegistry() {
  const reg = { lines: new Set(), labels: new Set(), boxes: new Set(), rank: 0 };
  const add = (set) => (bar, f) => {
    const o = { ...f, _o: bar * 16 + reg.rank };
    set.add(o);
    return o;
  };
  reg.line = add(reg.lines);
  reg.label = add(reg.labels);
  reg.box = add(reg.boxes);
  reg.drop = (o) => {
    if (!o) return;
    reg.lines.delete(o);
    reg.labels.delete(o);
    reg.boxes.delete(o);
  };
  // Texts that change on every bar are built only here, from a function stored on the label (_text),
  // so the formatting runs once per label that is still on screen. Fields starting with _ are private.
  reg.out = () => {
    const clean = (o) => {
      const r = {};
      for (const k in o) if (k[0] !== '_') r[k] = o[k];
      if (o._text) r.text = o._text(o);
      return r;
    };
    const take = (set, ok) =>
      [...set]
        .filter(ok)
        .sort((a, b) => a._o - b._o)
        .slice(-500)
        .map(clean);
    const f = Number.isFinite;
    return {
      lines: take(reg.lines, (l) => f(l.x1) && f(l.y1) && f(l.x2) && f(l.y2)),
      boxes: take(reg.boxes, (b) => f(b.x1) && f(b.y1) && f(b.x2) && f(b.y2)),
      labels: take(reg.labels, (l) => f(l.x) && (l.y == null || f(l.y))),
    };
  };
  return reg;
}

// ---------------------------------------------------------------------------------------------
// Phones
// ---------------------------------------------------------------------------------------------
// The same screen-size rule as the site's phone layout (js/phone.js). False outside a browser.
const onPhone = () => typeof matchMedia === 'function' && matchMedia('(max-width: 700px), (max-height: 500px) and (pointer: coarse)').matches;

// The few numbers worth keeping on a small screen, two to a row, in one box.
function phoneTable(c, a, rsi, closestSup, closestRes, cockpit) {
  const { q, n, close, digits } = c;
  const i = n - 1;
  const price = (v) => (isNum(v) ? v.toFixed(digits) : '-');
  const pairs = [];
  if (q.enableAtrEma) pairs.push(['ATR×', fmt(a.mult[i], '0.00')]);
  if (q.enableRsi) {
    pairs.push(['RSI', fmt(rsi[i], '0.0')]);
    if (q.showTable) pairs.push(['Sup', price(closestSup[i])], ['Res', price(closestRes[i])]);
  }
  if (cockpit) pairs.push(['ADR', `${fmt(cockpit.adr[i], '0.00')}%`], ['21EMA', fmt((close[i] - cockpit.s.ema21[i]) / cockpit.s.atr[i], '0.00')]);
  const rows = [];
  for (let k = 0; k < pairs.length; k += 2) rows.push([...pairs[k], ...(pairs[k + 1] || ['', ''])]);
  return { position: 'bottom_left', pane: 'price', rows };
}

// ---------------------------------------------------------------------------------------------
// Higher-timeframe candles built from the chart's bars and p.frames
// ---------------------------------------------------------------------------------------------
// For a timeframe: { self, candles, cidx, runHigh, runLow }.
//   self     the chart is already at or above this timeframe, so the bars themselves are used
//   candles  oldest first, the last one is still running
//   cidx[i]  the candle bar i belongs to
//   runHigh / runLow  the high / low of that candle up to bar i (a running candle, like Pine's)
function makeHtf(ta, bars, step, frames) {
  const memo = new Map();
  const n = bars.length;
  const finish = (self, candles) => {
    const cidx = new Array(n);
    const runHigh = new Array(n);
    const runLow = new Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      if (self) j = i;
      else while (j + 1 < candles.length && candles[j + 1].time <= bars[i].time) j++;
      cidx[i] = j;
      const same = i > 0 && cidx[i - 1] === j;
      runHigh[i] = same ? Math.max(runHigh[i - 1], bars[i].high) : bars[i].high;
      runLow[i] = same ? Math.min(runLow[i - 1], bars[i].low) : bars[i].low;
    }
    return { self, candles, cidx, runHigh, runLow };
  };
  // Finished candles from p.frames, then the ones built from lower candles on top. The newest built
  // candle is running, so it beats the frames; for older ones the frames hold the whole period.
  const merge = (built, tf) => {
    const map = new Map();
    const list = frames && Array.isArray(frames[tf]) ? frames[tf] : [];
    for (const c of list) {
      if (!c || !isNum(c.open) || !isNum(c.high) || !isNum(c.low) || !isNum(c.close)) continue;
      const time = ta.bucketStart(c.time, tf);
      map.set(time, { time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume || 0 });
    }
    const lastTime = built.length ? built[built.length - 1].time : null;
    for (const c of built) if (!map.has(c.time) || c.time === lastTime) map.set(c.time, c);
    return [...map.values()].sort((a, b) => a.time - b.time);
  };
  const get = (tf) => {
    if (memo.has(tf)) return memo.get(tf);
    let h;
    const sec = tfSeconds(tf);
    if (!n) h = finish(true, []);
    else if (step >= sec * 0.97) h = finish(true, bars);
    else if (tf === '1D' || tf === '4h') h = finish(false, tf === '1D' ? merge(ta.resample(bars, tf), tf) : ta.resample(bars, tf));
    else if (tf === '1W' || tf === '1M') h = finish(false, merge(ta.resample(get('1D').candles, tf), tf));
    else h = finish(false, ta.resample(get('1M').candles, tf)); // 3M and 12M
    memo.set(tf, h);
    return h;
  };
  return get;
}

// ---------------------------------------------------------------------------------------------
// Part 1: ATR / EMA overlay
// ---------------------------------------------------------------------------------------------
function atrPart(c) {
  const { ta, bars, close, q, n } = c;
  const ma50 = ta.sma(close, atLeast1(q.ma50Length, 50));
  const atr = ta.atr(bars, atLeast1(q.atrLength, 14));
  const atrPct = close.map((v, i) => atr[i] / v);
  const gain = close.map((v, i) => (v - ma50[i]) / ma50[i]);
  // Pine: atr_percent > 0 ? gain / atr_percent : 0
  const mult = close.map((_, i) => (atrPct[i] > 0 ? gain[i] / atrPct[i] : 0));
  const out = { atr, atrPct, gain, mult, ma50 };
  const on = q.enableAtrEma;
  out.sma20 = on ? ta.sma(close, atLeast1(q.ma20Length, 20)) : nanArray(n);
  out.emas = EMAS.map(([k]) => (on && q[`ema${k}Show`] ? ta.ema(close, atLeast1(q[`ema${k}Len`], 8)) : nanArray(n)));
  // The four dots
  out.dots = { purple: zeroArray(n), yellow: zeroArray(n), purpleDown: zeroArray(n), yellowDown: zeroArray(n) };
  if (on)
    for (let i = 0; i < n; i++) {
      const m = mult[i];
      if (m >= q.purpleThreshold) out.dots.purple[i] = 1;
      if (m >= q.yellowThreshold && m < q.purpleThreshold) out.dots.yellow[i] = 1;
      if (m <= -q.purpleThreshold) out.dots.purpleDown[i] = 1;
      if (m <= -q.yellowThreshold && m > -q.purpleThreshold) out.dots.yellowDown[i] = 1;
    }
  return out;
}

function atrTable(c, a) {
  const i = c.n - 1;
  const row = (label, value) => [{ text: label, bg: CLEAR }, { text: value, bg: CLEAR }];
  return {
    position: 'bottom_right',
    pane: 'price',
    rows: [
      row('ATR% Multiple From MA', fmt(a.mult[i], '0.00')),
      row('% Gain From MA', `${fmt(a.gain[i] * 100, '0.00')}%`),
      row('ATR %', `${fmt(a.atrPct[i] * 100, '0.00')}%`),
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// Part 2: RSI heatmap (the RSI and its signal line; the blocks; the table)
// ---------------------------------------------------------------------------------------------
const crossUp = (a, b, i) => i > 0 && a[i] > b[i] && a[i - 1] <= b[i - 1];
const crossDown = (a, b, i) => i > 0 && a[i] < b[i] && a[i - 1] >= b[i - 1];

// Support / resistance blocks. A bull block is the last red candle (within 11 bars) when the RSI
// crosses up through its signal line below 50; a bear block is the last green candle when it crosses
// down above 50. A block lives until the close breaks its level.
function rsiBlocks(c, rsi, signal, reg) {
  const { n, q, open, high, low, close } = c;
  const bull = tone(q.bullBaseColor), bear = tone(q.bearBaseColor);
  const blocks = [];
  const overlaps = (hi, lo) =>
    blocks.some((b) => (hi <= b.top && hi >= b.bot) || (lo >= b.bot && lo <= b.top) || (hi >= b.top && lo <= b.bot));
  const closestSup = nanArray(n), closestRes = nanArray(n);
  const wantAll = q.enableConfluence;
  const closestAt = (i) => {
    let sup = NAN, res = NAN, minSup = NAN, minRes = NAN;
    for (const b of blocks) {
      if (b.isBull) {
        const d = close[i] - b.bot;
        if (d >= 0 && (!isNum(minSup) || d < minSup)) { minSup = d; sup = b.bot; }
      } else {
        const d = b.top - close[i];
        if (d >= 0 && (!isNum(minRes) || d < minRes)) { minRes = d; res = b.top; }
      }
    }
    return [sup, res];
  };
  reg.rank = 1;
  for (let i = 0; i < n; i++) {
    const bullBlock = crossUp(rsi, signal, i) && rsi[i] < 50;
    const bearBlock = crossDown(rsi, signal, i) && rsi[i] > 50;
    if (bullBlock) {
      for (let k = 0; k <= 10; k++) {
        const j = i - k;
        if (j >= 0 && close[j] < open[j]) {
          const top = open[j], bot = low[j];
          if (!overlaps(top, bot)) {
            const rv = rsi[j];
            const color = gradient(rsi[j], 15, 50, bull, [bull[0], bull[1], bull[2], 0.2]);
            const line = reg.line(i, { x1: j, y1: bot, x2: i, y2: bot, color, width: 2 });
            const label = reg.label(i, { x: i, y: bot, text: '', _text: () => `RSI: ${fmt(rv, '#.##')}`, color, position: 'right', size: 'normal' });
            blocks.push({ line, label, top, bot, isBull: true });
          }
          break;
        }
      }
    }
    if (bearBlock) {
      for (let k = 0; k <= 10; k++) {
        const j = i - k;
        if (j >= 0 && close[j] > open[j]) {
          const top = high[j], bot = open[j];
          if (!overlaps(top, bot)) {
            const rv = rsi[j];
            const color = gradient(rsi[j], 50, 85, [bear[0], bear[1], bear[2], 0.2], bear);
            const line = reg.line(i, { x1: j, y1: top, x2: i, y2: top, color, width: 2 });
            const label = reg.label(i, { x: i, y: top, text: '', _text: () => `RSI: ${fmt(rv, '#.##')}`, color, position: 'right', size: 'normal' });
            blocks.push({ line, label, top, bot, isBull: false });
          }
          break;
        }
      }
    }
    // Check every block against this close, newest first
    for (let b = blocks.length - 1; b >= 0; b--) {
      const blk = blocks[b];
      const broken = blk.isBull ? close[i] < blk.bot : close[i] > blk.top;
      if (broken) {
        reg.drop(blk.label);
        blk.line.style = 'dashed';
        blk.line.color = C.gray;
        blk.line.width = 1;
        blocks.splice(b, 1);
      } else {
        blk.line.x2 = i;
        blk.label.x = i;
      }
    }
    if (i === n - 1 && blocks.length > q.maxActiveLevels) {
      const extra = blocks.splice(0, blocks.length - q.maxActiveLevels);
      for (const b of extra) {
        reg.drop(b.line);
        reg.drop(b.label);
      }
    }
    if (wantAll || i === n - 1) [closestSup[i], closestRes[i]] = closestAt(i);
  }
  return { closestSup, closestRes };
}

function rsiTable(c, closestSup, closestRes) {
  const { q, n, close } = c;
  const i = n - 1;
  const px = close[i];
  const bg = fade(C.black, 30);
  const white = '#ffffff';
  const head = (text) => ({ text, color: white, bg: '#4f5569' });
  const cell = (text, color = white) => ({ text, color, bg });
  const res = closestRes[i], sup = closestSup[i];
  const resRow = isNum(res)
    ? [cell('Nearest Resistance', q.bearBaseColor), cell(fmt(res, '#.##')), cell(`${fmt(res - px, '#.##')} (${fmt(((res - px) / px) * 100, '#.##')}%)`, q.bearBaseColor)]
    : [cell('Nearest Resistance', q.bearBaseColor), cell('None Active'), cell('-', q.bearBaseColor)];
  const supRow = isNum(sup)
    ? [cell('Nearest Support', q.bullBaseColor), cell(fmt(sup, '#.##')), cell(`${fmt(px - sup, '#.##')} (${fmt(((px - sup) / px) * 100, '#.##')}%)`, q.bullBaseColor)]
    : [cell('Nearest Support', q.bullBaseColor), cell('None Active'), cell('-', q.bullBaseColor)];
  return {
    position: q.tablePos,
    rows: [[head('Level Type'), head('Price Value'), head('Distance (Points / %)')], [cell('Current Close'), cell(fmt(px, '#.##')), cell('Pivot Center')], resRow, supRow],
  };
}

// ---------------------------------------------------------------------------------------------
// Part 5: Stochastic RSI
// ---------------------------------------------------------------------------------------------
// Highest / lowest over n values that are all there (Pine gives na when one is missing).
function windowExtreme(src, n, pickMax) {
  const out = nanArray(src.length);
  for (let i = n - 1; i < src.length; i++) {
    let best = pickMax ? -Infinity : Infinity;
    let ok = true;
    for (let j = i - n + 1; j <= i; j++) {
      const v = src[j];
      if (!isNum(v)) { ok = false; break; }
      if (pickMax ? v > best : v < best) best = v;
    }
    if (ok) out[i] = best;
  }
  return out;
}
function stochRsi(c) {
  const { ta, bars, q } = c;
  const rsi = ta.rsi(ta.source(bars, q.source || 'close'), atLeast1(q.srsiRsiLen, 14));
  const len = atLeast1(q.srsiStochLen, 14);
  const hi = windowExtreme(rsi, len, true), lo = windowExtreme(rsi, len, false);
  const raw = rsi.map((v, i) => (100 * (v - lo[i])) / (hi[i] - lo[i]));
  const k = ta.sma(raw, atLeast1(q.srsiK, 3));
  const d = ta.sma(k, atLeast1(q.srsiD, 3));
  return { k, d };
}

// ---------------------------------------------------------------------------------------------
// Part 3: Volume surge
// ---------------------------------------------------------------------------------------------
function volumePart(c, reg) {
  const { ta, bars, q, n, close } = c;
  const bg = new Array(n).fill(null);
  if (!q.enableVolSurge || !n) return bg;
  const volume = bars.map((b) => (isNum(b.volume) ? b.volume : 0));
  if (!volume.some((v) => v > 0)) return bg; // no volume (forex): nothing to highlight
  const avg = ta.sma(volume, atLeast1(q.volLength, 30));
  reg.rank = 2;
  for (let i = 0; i < n; i++) {
    const multiple = volume[i] / avg[i];
    if (!Number.isFinite(multiple) || !(multiple > q.surgeMult)) continue;
    const up = i > 0 && close[i] >= close[i - 1]; // Pine: close >= close[1], false on the first bar
    const base = up ? q.surgeUpColor : q.surgeDownColor;
    bg[i] = fade(base, q.surgeBgTransp);
    if (!c.compact) reg.label(i, { x: i, text: `${fmt(multiple, '#.#')}x`, position: 'below', bg: fade(base, q.surgeBoxTransp), color: q.surgeTextColor, size: 'small' });
  }
  return bg;
}

// ---------------------------------------------------------------------------------------------
// Part 4: Structure pivot
// ---------------------------------------------------------------------------------------------
// Pine's ta.pivotlow / ta.pivothigh with the same number of bars on both sides, seen from bar i:
// the pivot is bar i - len. The centre must tie or beat the bars before it and strictly beat the
// bars after it (so a flat top is marked on its last bar), like ta.lowestbars / ta.highestbars.
function pivotAt(series, i, len, isLow) {
  const mid = i - len;
  if (mid < len) return NAN;
  const v = series[mid];
  for (let j = mid - len; j < mid; j++) if (isLow ? series[j] < v : series[j] > v) return NAN;
  for (let j = mid + 1; j <= i; j++) if (isLow ? series[j] <= v : series[j] >= v) return NAN;
  return v;
}

function newPivotState(len, isLong) {
  return { len, isLong, prevP: NAN, prevIdx: NAN, currP: NAN, currIdx: NAN, isSetup: false, breakVal: NAN, breakIdx: NAN };
}

function updatePivotState(st, i, high, low) {
  const p = pivotAt(st.isLong ? low : high, i, st.len, st.isLong);
  if (!isNum(p)) return;
  const setup = isNum(st.currP) && (st.isLong ? p > st.currP : p < st.currP);
  st.prevP = st.currP;
  st.prevIdx = st.currIdx;
  st.currP = p;
  st.currIdx = i - st.len;
  st.isSetup = setup;
  st.breakVal = NAN;
  st.breakIdx = NAN;
  if (setup && isNum(st.prevIdx)) {
    // The extreme between the two pivots: the highest high for longs, the lowest low for shorts
    let best = st.isLong ? 0 : 1000000, bestIdx = -1;
    for (let k = st.prevIdx + 1; k <= st.currIdx - 1; k++) {
      const v = st.isLong ? high[k] : low[k];
      if (st.isLong ? v > best : v < best) { best = v; bestIdx = k; }
    }
    if (bestIdx !== -1) {
      st.breakVal = best;
      st.breakIdx = bestIdx;
    }
  }
}

function findWinner(states, mode) {
  let w = null;
  for (const st of states) {
    if (!(st.isSetup && isNum(st.breakVal))) continue;
    let upd = false;
    if (!w) upd = true;
    else if (mode === 'Tightest Structure') upd = st.isLong ? st.breakVal < w.breakVal : st.breakVal > w.breakVal;
    else if (mode === 'Longest Length') upd = true;
    if (upd) w = st;
  }
  return w;
}

// The counter-trend line: from the highest short-side pivot to the pivot with the steepest rise.
function counterCoordinates(states, limitIdx) {
  let anchorVal = -1000000, ax = NAN, ay = NAN;
  for (const st of states) {
    if (isNum(st.prevIdx) && isNum(st.prevP) && st.prevIdx <= limitIdx && st.prevP > anchorVal) {
      anchorVal = st.prevP; ax = st.prevIdx; ay = st.prevP;
    }
    if (isNum(st.currIdx) && isNum(st.currP) && st.currIdx <= limitIdx && st.currP > anchorVal) {
      anchorVal = st.currP; ax = st.currIdx; ay = st.currP;
    }
  }
  if (!isNum(ax)) return null;
  let best = NAN, x2 = NAN, y2 = NAN;
  for (const st of states) {
    if (isNum(st.currIdx) && isNum(st.currP) && st.currIdx > ax && st.currIdx < limitIdx) {
      const m = (st.currP - ay) / (st.currIdx - ax);
      if (!isNum(best) || m > best) { best = m; x2 = st.currIdx; y2 = st.currP; }
    }
  }
  return isNum(x2) ? { x1: ax, y1: ay, x2, y2 } : null;
}

function structurePivot(c, reg) {
  const { ta, n, q, high, low, close } = c;
  const res = {
    setup: new Array(n).fill(false), stopL: nanArray(n), breakVal: nanArray(n),
    s1st: zeroArray(n), s2nd: zeroArray(n), tp1: zeroArray(n), tp2: zeroArray(n), stop: zeroArray(n), ll: zeroArray(n), counter: zeroArray(n),
  };
  const minLen = atLeast1(q.pvMinLen, 2), maxLen = atLeast1(q.pvMaxLen, 5);
  if (maxLen < minLen) return res;
  const longStates = [], shortStates = [];
  for (let len = minLen; len <= maxLen; len++) {
    longStates.push(newPivotState(len, true));
    shortStates.push(newPivotState(len, false));
  }
  const fibFirst = Number(q.pvFibFirst) || 0.618, fibTp1 = Number(q.pvFibTp1) || 0.618, fibTp2 = Number(q.pvFibTp2) || 0.618;
  const maSource = q.pvMaSrc === 'Low' ? low : q.pvMaSrc === 'High' ? high : close;
  const maLen = atLeast1(q.pvMaLen, 21);
  const maStop = q.pvMaType === 'SMA' ? ta.sma(maSource, maLen) : ta.ema(maSource, maLen);
  const size = q.pvTextSize, width = q.pvWidth;
  const txt = (v) => fmt(v, '#,###.##');
  const pct = (v) => fmt(v, '#.#');

  // The drawn objects (Pine's DrawObjects) and the history lists
  const d = {
    lTrend: null, lPivot: null, lFirst: null, lStop: null, lCounter: null,
    lblPrice: null, lblFirst: null, lblStop: null, lblCurr: null, lblPrev: null,
    lTarget1: null, lblTarget1: null, lTarget2: null, lblTarget2: null,
    sig: 0, fib1st: NAN, tp1: NAN, tp2: NAN, phase: 1,
    cntLocked: false, cntX1: NAN, cntY1: NAN, cntX2: NAN, cntY2: NAN,
  };
  const histLines = [], histLabels = [];
  reg.rank = 3;
  // text may be a function: it is only run for labels that are still alive when the result is built
  const label = (bar, x, y, text, color, position) =>
    typeof text === 'function'
      ? reg.label(bar, { x, y, text: '', _text: text, color, position, size })
      : reg.label(bar, { x, y, text, color, position, size });
  const line = (bar, x1, y1, x2, y2, color, style) => reg.line(bar, { x1, y1, x2, y2, color, width, style });

  const cleanupFib = () => {
    for (const k of ['lFirst', 'lblFirst', 'lStop', 'lblStop', 'lTarget1', 'lblTarget1', 'lTarget2', 'lblTarget2']) {
      reg.drop(d[k]);
      d[k] = null;
    }
    d.fib1st = NAN; d.tp1 = NAN; d.tp2 = NAN; d.phase = 1;
  };
  const isBottom = (t) => t.includes('LL') || t.includes('HL');
  // Several labels on the same bar are merged into one: "LL-HL"
  const pushStack = (arr, lbl) => {
    let merged = false;
    const limit = Math.min(20, arr.length);
    for (let k = 1; k <= limit; k++) {
      const h = arr[arr.length - k];
      if (h.x === lbl.x && isBottom(h.text) === isBottom(lbl.text)) {
        if (!h.text.includes(lbl.text)) h.text = `${h.text}-${lbl.text}`;
        reg.drop(lbl);
        merged = true;
        break;
      }
    }
    if (!merged) arr.push(lbl);
  };

  // Draws for the winning state. Returns the counter-trend value, and whether it failed / was created.
  const draw = (w, i) => {
    let cnt = NAN, justCreated = false, localFail = false;
    const cBase = q.pvColLong;
    const sig = w.currIdx * 1000 + w.len * 10 + (w.isSetup ? 1 : 0);
    if (sig !== d.sig) {
      reg.drop(d.lTrend);
      reg.drop(d.lCounter);
      cleanupFib();
      if (d.lPivot) {
        if (q.pvShowHistory) {
          d.lPivot.color = q.pvColHist;
          d.lPivot.width = q.pvWidthHist;
          d.lPivot.style = q.pvStyleHist;
          let saved = null;
          if (q.pvShowPriceHistory && d.lblPrice) {
            for (const hl of histLines)
              if (hl.p && hl.p.y === d.lblPrice.y) {
                reg.drop(hl.p);
                hl.p = null;
              }
            d.lblPrice.color = q.pvColHist;
            d.lblPrice.text = `Past Pivot = ${txt(d.lblPrice.y)}`;
            saved = d.lblPrice;
          } else reg.drop(d.lblPrice);
          histLines.push({ l: d.lPivot, p: saved });
        } else {
          reg.drop(d.lPivot);
          reg.drop(d.lblPrice);
        }
        if (q.pvShowLabelHistory) {
          if (d.lblCurr) { d.lblCurr.color = q.pvColHist; pushStack(histLabels, d.lblCurr); }
          if (d.lblPrev) { d.lblPrev.color = q.pvColHist; pushStack(histLabels, d.lblPrev); }
        } else {
          reg.drop(d.lblCurr);
          reg.drop(d.lblPrev);
        }
      } else {
        reg.drop(d.lPivot);
        reg.drop(d.lblPrice);
        reg.drop(d.lblCurr);
        reg.drop(d.lblPrev);
      }
      d.lTrend = d.lPivot = d.lCounter = d.lblPrice = d.lblCurr = d.lblPrev = null;
      d.cntLocked = false;
      d.cntX1 = d.cntY1 = d.cntX2 = d.cntY2 = NAN;

      if (isNum(w.currP)) {
        if (q.pvShowLabels) d.lblCurr = label(i, w.currIdx, w.currP, w.isSetup ? 'HL' : 'LL', cBase, 'below');
        if (w.isSetup && isNum(w.prevIdx)) {
          if (q.pvShowLabels) d.lblPrev = label(i, w.prevIdx, w.prevP, 'LL', cBase, 'below');
          if (q.pvShowTrend) d.lTrend = line(i, w.prevIdx, w.prevP, w.currIdx, w.currP, cBase, q.pvStyleTrend);
          if (isNum(w.breakIdx)) {
            const bv = w.breakVal, range = w.breakVal - w.currP;
            const fv1 = w.currP + range * fibFirst, tp1 = w.currP + range * fibTp1, tp2 = w.currP + range * fibTp2;
            d.fib1st = fv1; d.tp1 = tp1; d.tp2 = tp2; d.phase = 1;
            if (q.pvShowPLine) {
              d.lPivot = line(i, w.breakIdx, w.breakVal, i + 5, w.breakVal, cBase, q.pvStylePivot);
              d.lblPrice = label(i, i + 5, w.breakVal, () => `2nd = ${txt(bv)}`, cBase, 'right');
            }
            if (q.pvShowFirst) {
              d.lFirst = line(i, w.currIdx + w.len, fv1, i + 5, fv1, q.pvColFirst, q.pvStyleFirst);
              d.lblFirst = label(i, i + 5, fv1, () => `1st = ${txt(fv1)}`, q.pvColFirst, 'right');
            }
            if (q.pvShowStop) {
              const s0 = maStop[i], c0 = close[i];
              d.lStop = line(i, i, s0, i + 5, s0, q.pvColStop, q.pvStyleStop);
              d.lblStop = label(i, i + 5, s0, () => `Stop = ${txt(s0)} (${pct(((s0 - c0) / c0) * 100)}%)`, q.pvColStop, 'right');
            }
            const avg12 = (fv1 + bv) / 2;
            const target = (name, tp) => () =>
              `${name} = ${txt(tp)} (${pct(((tp - fv1) / fv1) * 100)}/${pct(((tp - bv) / bv) * 100)}/${pct(((tp - avg12) / avg12) * 100)})`;
            if (q.pvShowTp1) {
              d.lTarget1 = line(i, w.breakIdx, tp1, i + 5, tp1, q.pvColTarget, q.pvStyleTarget);
              d.lblTarget1 = label(i, i + 5, tp1, target('TP1', tp1), q.pvColTarget, 'right');
            }
            if (q.pvShowTp2) {
              d.lTarget2 = line(i, w.breakIdx, tp2, i + 5, tp2, q.pvColTarget, q.pvStyleTarget);
              d.lblTarget2 = label(i, i + 5, tp2, target('TP2', tp2), q.pvColTarget, 'right');
            }
          }
        }
      }
      if (w.isSetup) justCreated = true;
      d.sig = sig;
    }

    // Counter trend
    let drawCnt = false;
    if (q.pvShowCounter && !w.isSetup) {
      let co = null;
      if (q.pvLockCounter && d.cntLocked) co = { x1: d.cntX1, y1: d.cntY1, x2: d.cntX2, y2: d.cntY2 };
      else co = counterCoordinates(shortStates, w.currIdx);
      if (co) {
        drawCnt = true;
        const m = (co.y2 - co.y1) / (co.x2 - co.x1);
        cnt = co.y2 + m * (i - co.x2);
        // Pine deletes and redraws this line every bar; changing the same line gives the same picture
        const ty = co.y2 + m * (i + 5 - co.x2);
        if (d.lCounter) {
          d.lCounter.x1 = co.x1; d.lCounter.y1 = co.y1; d.lCounter.x2 = i + 5; d.lCounter.y2 = ty;
        } else d.lCounter = line(i, co.x1, co.y1, i + 5, ty, q.pvColCounter, q.pvStyleCounter);
        if (q.pvLockCounter && !d.cntLocked && close[i] > cnt) {
          d.cntLocked = true;
          d.cntX1 = co.x1; d.cntY1 = co.y1; d.cntX2 = co.x2; d.cntY2 = co.y2;
        }
      }
    }
    if (!drawCnt) {
      reg.drop(d.lCounter);
      d.lCounter = null;
    }

    if (w.isSetup) {
      for (const [l, lb] of [[d.lPivot, d.lblPrice], [d.lFirst, d.lblFirst], [d.lTarget1, d.lblTarget1], [d.lTarget2, d.lblTarget2]]) {
        if (l) l.x2 = i + 5;
        if (lb) lb.x = i + 5;
      }
      if (d.phase === 1 && isNum(w.breakVal) && high[i] >= w.breakVal) d.phase = 2;
      if (d.phase === 2 && isNum(d.tp1) && high[i] >= d.tp1) d.phase = 3;
      const stopNow = d.phase === 1 ? maStop[i] : d.phase === 2 ? d.fib1st : Math.max(d.fib1st, maStop[i]);
      if (d.lStop) {
        d.lStop.x1 = i; d.lStop.x2 = i + 5; d.lStop.y1 = stopNow; d.lStop.y2 = stopNow;
      }
      if (d.lblStop) {
        const eq = stopNow === d.fib1st;
        d.lblStop.x = i + 5;
        d.lblStop.y = stopNow;
        const cl = close[i];
        d.lblStop._text = () => `${eq ? 'Stop / 1st = ' : 'Stop = '}${txt(stopNow)} (${pct(((stopNow - cl) / cl) * 100)}%)`;
      }
      if (d.lblFirst) {
        const f1 = d.fib1st, hide = stopNow === f1 && d.lblStop;
        d.lblFirst._text = () => (hide ? '' : `1st = ${txt(f1)}`);
      }
      if (d.lFirst) d.lFirst.color = stopNow === d.fib1st && d.lStop ? fade(q.pvColFirst, 100) : q.pvColFirst;
      if (!justCreated && low[i] < maStop[i]) {
        w.isSetup = false;
        localFail = true;
        for (const k of ['lTrend', 'lPivot', 'lblPrice', 'lblCurr', 'lblPrev']) {
          reg.drop(d[k]);
          d[k] = null;
        }
        cleanupFib();
        d.sig = -1;
      }
    }
    return [cnt, localFail];
  };

  let lastLL = NAN; // Pine's var: the previous pivot low of the winner, updated on every bar
  let live = null; // the setup that was active on the previous bar, for the stop alert
  for (let i = 0; i < n; i++) {
    for (const st of longStates) {
      updatePivotState(st, i, high, low);
      if (st.isSetup && isNum(st.currP) && low[i] < st.currP) st.isSetup = false;
    }
    for (const st of shortStates) {
      updatePivotState(st, i, high, low);
      if (st.isSetup && isNum(st.currP) && high[i] > st.currP) st.isSetup = false;
    }
    let w = findWinner(longStates, q.pvPriority);
    if (!w) w = longStates[0];
    if (!w.isSetup && isNum(w.currP) && low[i] < w.currP) {
      w.currP = low[i];
      w.currIdx = i;
    }
    // History lines follow the chart and are removed when too old
    if (q.pvShowHistory)
      for (let k = histLines.length - 1; k >= 0; k--) {
        const hl = histLines[k];
        hl.l.x2 = i + 5;
        if (hl.p) hl.p.x = i + 5;
        if (q.pvLimitHistory && i - hl.l.x1 > q.pvHistBars) {
          reg.drop(hl.l);
          reg.drop(hl.p);
          histLines.splice(k, 1);
        }
      }
    if (q.pvShowLabelHistory)
      for (let k = histLabels.length - 1; k >= 0; k--)
        if (q.pvLimitHistory && i - histLabels[k].x > q.pvHistBars) {
          reg.drop(histLabels[k]);
          histLabels.splice(k, 1);
        }
    const [cnt] = draw(w, i);

    const stopL = d.phase === 1 ? maStop[i] : d.phase === 2 ? d.fib1st : Math.max(d.fib1st, maStop[i]);
    lastLL = w.prevP;
    res.setup[i] = w.isSetup;
    res.stopL[i] = stopL;
    res.breakVal[i] = w.breakVal;

    // Screener signals (close based); all use the values after drawing
    if (i > 0) {
      const p1 = close[i - 1], cl = close[i], on = w.isSetup;
      if (on && isNum(d.fib1st) && p1 <= d.fib1st && cl > d.fib1st && (!isNum(w.breakVal) || cl <= w.breakVal)) res.s1st[i] = 1;
      if (on && isNum(w.breakVal) && p1 <= w.breakVal && cl > w.breakVal && (!isNum(d.tp1) || cl <= d.tp1)) res.s2nd[i] = 1;
      if (on && isNum(d.tp1) && p1 <= d.tp1 && cl > d.tp1 && (!isNum(d.tp2) || cl <= d.tp2)) res.tp1[i] = 1;
      if (on && isNum(d.tp2) && p1 <= d.tp2 && cl > d.tp2) res.tp2[i] = 1;
      // Stop Hit belongs to the setup that was live before this bar, so it still fires when this
      // same bar cancels that setup. A setup born on this bar has no stop to hit yet.
      if (live) {
        const kept = on && d.sig === live.sig;
        const level = kept ? stopL : live.phase === 1 ? maStop[i] : live.phase === 2 ? live.fib1st : Math.max(live.fib1st, maStop[i]);
        if (p1 >= level && cl < level) res.stop[i] = 1;
      }
      if (isNum(lastLL) && p1 >= lastLL && cl < lastLL) res.ll[i] = 1;
      if (isNum(cnt) && p1 <= cnt && cl > cnt) res.counter[i] = 1;
    }
    live = w.isSetup && isNum(d.fib1st) ? { sig: d.sig, phase: d.phase, fib1st: d.fib1st } : null;
  }
  return res;
}

// ---------------------------------------------------------------------------------------------
// Part 6: Darvas lines / box
// ---------------------------------------------------------------------------------------------
function darvasPart(c, reg) {
  const { ta, bars, n, q, high, low, open, close } = c;
  const res = { rangeHigh: nanArray(n), rangeLow: nanArray(n), any: zeroArray(n), up: zeroArray(n), down: zeroArray(n), retest: zeroArray(n) };
  const rangeLen = atLeast1(q.drvRangeLen, 10);
  const srcHigh = q.drvLineSource === 'Wicks' ? high : close.map((v, i) => Math.max(open[i], v));
  const srcLow = q.drvLineSource === 'Wicks' ? low : close.map((v, i) => Math.min(open[i], v));
  const hh = ta.highest(srcHigh, rangeLen), ll = ta.lowest(srcLow, rangeLen);
  const atr = ta.atr(bars, atLeast1(q.drvAtrLen, 14));
  const retestBars = atLeast1(q.drvRetestBars, 20);
  const lowestRaw = ta.lowest(low, retestBars), highestRaw = ta.highest(high, retestBars);
  const lineStyle = { Dotted: 'dotted', Dashed: 'dashed' }[q.drvLineStyle] || 'solid';
  const digits = c.digits;
  const priceText = (v) => v.toFixed(digits);
  const priceColor = themeText(q.drvPriceColor, '#ffffff');
  const progressText = themeText(q.drvProgressText, '#000000');
  const width = q.drvWidth;

  let phase = 0, armedStart = NAN, cooldownStart = NAN, rangeHigh = NAN, rangeLow = NAN, phase0Bar = NAN;
  let topLine = null, botLine = null, topActive = null, botActive = null, topProg = null, botProg = null;
  let finalHigh = NAN, finalLow = NAN, breakUp = false, breakDn = false, isRetested = false, trigger = false;
  reg.rank = 4;
  for (let i = 0; i < n; i++) {
    const prevPhase = phase, prevUp = breakUp, prevDn = breakDn, prevTrigger = trigger, prevHigh = rangeHigh, prevLow = rangeLow;

    if (phase === 0) {
      rangeHigh = hh[i];
      rangeLow = ll[i];
      if (rangeHigh - rangeLow <= atr[i] * q.drvMaxAtr) {
        armedStart = i - rangeLen + 1;
        finalHigh = rangeHigh;
        finalLow = rangeLow;
        reg.drop(topLine);
        reg.drop(botLine);
        topLine = reg.line(i, { x1: armedStart, y1: rangeHigh, x2: i, y2: rangeHigh, color: q.drvWaitUp, width: 1, style: 'dashed' });
        botLine = reg.line(i, { x1: armedStart, y1: rangeLow, x2: i, y2: rangeLow, color: q.drvWaitDn, width: 1, style: 'dashed' });
        phase0Bar = i;
        phase = 1;
      }
    }
    if (phase === 1 && i > phase0Bar) phase = 2;

    if (phase === 2) {
      reg.drop(topProg);
      reg.drop(botProg);
      breakUp = close[i] > rangeHigh;
      breakDn = close[i] < rangeLow;
      if (breakUp || breakDn) {
        reg.drop(topLine);
        reg.drop(botLine);
        if (q.drvMode === 'Lines') {
          topActive = reg.line(i, { x1: armedStart, y1: rangeHigh, x2: i, y2: rangeHigh, color: q.drvUpColor, width, style: lineStyle });
          botActive = reg.line(i, { x1: armedStart, y1: rangeLow, x2: i, y2: rangeLow, color: q.drvDnColor, width, style: lineStyle });
        } else if (q.drvMode === 'Box') {
          const border = breakUp ? fade(q.drvBullBorder, 20) : fade(q.drvBearBorder, 20);
          const fill = breakUp ? fade(q.drvBullBg, 85) : fade(q.drvBearBg, 85);
          topActive = reg.line(i, { x1: armedStart, y1: rangeHigh, x2: i, y2: rangeHigh, color: border, width, style: lineStyle });
          botActive = reg.line(i, { x1: armedStart, y1: rangeLow, x2: i, y2: rangeLow, color: border, width, style: lineStyle });
          reg.box(i, { x1: armedStart, y1: rangeHigh, x2: i, y2: rangeLow, color: fill });
          reg.line(i, { x1: armedStart, y1: rangeLow, x2: armedStart, y2: rangeHigh, color: border, width, style: lineStyle });
          reg.line(i, { x1: i, y1: rangeLow, x2: i, y2: rangeHigh, color: border, width, style: lineStyle });
        }
        if (q.drvShowHL) {
          let highText = priceText(finalHigh);
          if (q.drvShowPeriod) highText += ` (${i - armedStart + 1})`;
          const offset = atr[i] * q.drvOffset;
          reg.label(i, { x: armedStart, y: rangeHigh + offset, text: highText, color: priceColor, position: 'right', size: q.drvPriceSize });
          reg.label(i, { x: armedStart, y: rangeLow - offset, text: priceText(finalLow), color: priceColor, position: 'right', size: 'small' });
        }
        cooldownStart = i;
        phase = 3;
        isRetested = false;
      } else {
        let extended = false;
        if (srcHigh[i] > rangeHigh) { rangeHigh = srcHigh[i]; finalHigh = srcHigh[i]; extended = true; }
        if (srcLow[i] < rangeLow) { rangeLow = srcLow[i]; finalLow = srcLow[i]; extended = true; }
        if (extended && topLine && botLine) {
          topLine.y1 = topLine.y2 = rangeHigh;
          botLine.y1 = botLine.y2 = rangeLow;
        }
        const labelX = i + 3;
        if (topLine) topLine.x2 = labelX;
        if (botLine) botLine.x2 = labelX;
        if (q.drvShowProgress) {
          const fromHigh = rangeHigh > 0 ? (100 * (rangeHigh - close[i])) / rangeHigh : NAN;
          const fromLow = close[i] > 0 ? (100 * (close[i] - rangeLow)) / close[i] : NAN;
          const topText = `${priceText(rangeHigh)}\n${isNum(fromHigh) ? `${fmt(fromHigh, '#.00')}%` : ''}`;
          const botText = `${priceText(rangeLow)}\n${isNum(fromLow) ? `${fmt(fromLow, '#.00')}%` : ''}`;
          const bg = fade(q.drvProgressBg, 80);
          topProg = reg.label(i, { x: labelX, y: rangeHigh, text: topText, bg, color: progressText, position: 'right', size: 'small' });
          botProg = reg.label(i, { x: labelX, y: rangeLow, text: botText, bg, color: progressText, position: 'right', size: 'small' });
        }
      }
    }

    if (phase === 3) {
      const lookback = i - cooldownStart;
      trigger = false;
      if (q.drvShowRetest && !isRetested && lookback > 0) {
        const linePrice = prevUp ? prevHigh : prevLow;
        const gap = (linePrice * q.drvRetestGap) / 100;
        let retest = false;
        if (prevUp) {
          if (lowestRaw[i] >= linePrice - gap && lowestRaw[i] < linePrice) retest = true;
        } else if (prevDn) {
          if (highestRaw[i] <= linePrice + gap && highestRaw[i] > linePrice) retest = true;
        }
        if (retest) {
          isRetested = true;
          trigger = true;
          if (prevUp && topActive) {
            topActive.x2 = i;
            topActive.color = q.drvRetestColor;
          } else if (prevDn && botActive) {
            botActive.x2 = i;
            botActive.color = q.drvRetestColor;
          }
        }
      }
      if (i - cooldownStart >= atLeast1(q.drvCooldown, 13)) {
        phase = 0;
        isRetested = false;
      }
    }

    res.rangeHigh[i] = rangeHigh;
    res.rangeLow[i] = rangeLow;
    const upTrigger = prevPhase === 2 && phase === 3 && breakUp;
    const downTrigger = prevPhase === 2 && phase === 3 && breakDn;
    const retestTrigger = trigger && !prevTrigger && phase === 3;
    if (upTrigger) res.up[i] = 1;
    if (downTrigger) res.down[i] = 1;
    if (retestTrigger) res.retest[i] = 1;
    if (upTrigger || downTrigger || retestTrigger) res.any[i] = 1;
  }
  return res;
}

// ---------------------------------------------------------------------------------------------
// Part 7: Chart info and signature
// ---------------------------------------------------------------------------------------------
const STOCK_PREFIXES = ['US', 'NASDAQ', 'NYSE', 'AMEX', 'ARCA', 'BATS', 'OTC'];
const QUOTES = ['USDT', 'USDC', 'BUSD', 'FDUSD', 'TUSD', 'USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'CHF', 'NZD', 'BTC', 'ETH', 'BNB', 'TRY', 'KRW'];
// "BTCUSDT" -> "BTC/USDT", "EURUSD" -> "EUR/USD", a stock keeps its ticker.
function pairText(prefix, ticker, delimiter) {
  const t = ticker.replace(/\.P$/i, '');
  if (STOCK_PREFIXES.includes(prefix.toUpperCase())) return ticker;
  for (const quote of QUOTES) if (t.endsWith(quote) && t.length - quote.length >= 2) return `${t.slice(0, -quote.length)}${delimiter}${quote}`;
  return ticker;
}
const GHOST = 53; // the original's text colours are #ffffff77: 53% see-through

function chartInfoTables(c) {
  const { q } = c;
  const symbol = String(c.chartSymbol || '');
  const colon = symbol.indexOf(':');
  const prefix = colon >= 0 ? symbol.slice(0, colon) : '';
  const ticker = colon >= 0 ? symbol.slice(colon + 1) : symbol;
  const text = (t, hex) => ({ text: t, color: fade(hex, GHOST), bg: CLEAR });
  const tables = [];

  if (q.ciMarketTable) {
    const now = new Date();
    const pair = pairText(prefix, ticker, q.ciDelimiter) + (q.ciShowTimeframe ? ` ${tfLabel(c.tf)}` : '');
    const exchange = q.ciShowExchange ? prefix : '';
    const date = q.ciShowDate ? `${now.getUTCDate()}/${now.getUTCMonth() + 1}/${now.getUTCFullYear()}` : '';
    // Pine's grid has 2 columns and 5 rows; the exchange sits left of the pair, or above it
    const rows = [];
    if (q.ciExchangeTop) {
      if (exchange) rows.push([text('', q.ciExchangeColor), text(exchange, q.ciExchangeColor)]);
      rows.push([text('', q.ciPairColor), text(pair, q.ciPairColor)]);
    } else rows.push([text(exchange, q.ciExchangeColor), text(pair, q.ciPairColor)]);
    if (date) rows.push([text('', q.ciDateColor), text(date, q.ciDateColor)]);
    if (q.ciSigSpacing) rows.push([text('', q.ciDateColor), text('', q.ciDateColor)]);
    if (q.ciShowSig) rows.push([text('', q.ciSigColor), text(q.ciSigText, q.ciSigColor)]);
    tables.push({ position: `${q.ciVertical}_${q.ciHorizontal}`, pane: 'price', rows });
  }

  if (q.ciSigTable) {
    // Pine's grid has 1 column and 5 rows. The cells are set in this order, a later one replacing an
    // earlier one in the same row; a line that is switched off leaves an empty cell.
    const grid = new Array(5).fill(null);
    const show = [q.ciLine1Show, q.ciLine2Show, q.ciLine3Show];
    const row1 = show[0] && !show[1] && !show[2] ? 4 : show[0] && show[1] && !show[2] ? 2 : show[0] && !show[1] && show[2] ? 2 : 0;
    const row2 = show[1] && !show[2] ? 4 : 2;
    if (q.ciLine1Space) grid[1] = { cell: text('', q.ciLine1Color), keep: true };
    if (q.ciLine2Space) grid[3] = { cell: text('', q.ciLine2Color), keep: true };
    grid[4] = { cell: text(show[2] ? q.ciLine3Text : '', q.ciLine3Color), keep: show[2] };
    grid[row2] = { cell: text(show[1] ? q.ciLine2Text : '', q.ciLine2Color), keep: show[1] };
    grid[row1] = { cell: text(show[0] ? q.ciLine1Text : '', q.ciLine1Color), keep: show[0] };
    const rows = grid.filter((g) => g && g.keep).map((g) => [g.cell]);
    if (rows.length) tables.push({ position: `${q.ciSigVertical}_${q.ciSigHorizontal}`, pane: 'price', rows });
  }
  return tables;
}

// ---------------------------------------------------------------------------------------------
// Part 8: Key levels
// ---------------------------------------------------------------------------------------------
// "0800-1600" -> minutes of the day, or null.
function parseSession(text) {
  const m = /^\s*(\d{2})(\d{2})\s*-\s*(\d{2})(\d{2})/.exec(String(text || ''));
  if (!m) return null;
  return [Number(m[1]) * 60 + Number(m[2]), Number(m[3]) * 60 + Number(m[4])];
}

// One FX session, the way the original tracks it. The high starts at 0 and the low at the close,
// and they restart on every bar outside the session. The open is only taken when a session
// starts after at least one bar outside it. Only intraday bars can be "in" a session.
function sessionState(c, session) {
  const { bars, n, close, high, low, open } = c;
  const range = parseSession(session);
  const out = { high: 0, low: 0, open: 0, time: n ? bars[0].time : 0 };
  if (!n || !range || c.step >= DAY) return out;
  const [a, z] = range;
  const inside = (t) => {
    const m = (((t % DAY) + DAY) % DAY) / 60;
    return a <= z ? m >= a && m < z : m >= a || m < z;
  };
  let curHigh = 0, curLow = close[0], oneFalse = false;
  for (let i = 0; i < n; i++) {
    if (inside(bars[i].time)) {
      if (high[i] > curHigh) curHigh = high[i];
      if (low[i] < curLow) curLow = low[i];
      if (oneFalse) {
        out.time = bars[i].time;
        out.open = open[i];
      }
      out.high = curHigh;
      out.low = curLow;
      oneFalse = false;
    } else {
      if (oneFalse === false) {
        out.high = curHigh;
        out.low = curLow;
      }
      oneFalse = true;
      curHigh = 0;
      curLow = close[i];
    }
  }
  return out;
}

// Per bar values of the day / week / month: its open, and the previous candle's high and low.
function perBarLevels(h, bars) {
  const n = bars.length;
  const open = nanArray(n), prevHigh = nanArray(n), prevLow = nanArray(n);
  for (let i = 0; i < n; i++) {
    const k = h.cidx[i];
    open[i] = h.candles[k] ? h.candles[k].open : NAN;
    if (k > 0 && h.candles[k - 1]) {
      prevHigh[i] = h.candles[k - 1].high;
      prevLow[i] = h.candles[k - 1].low;
    }
  }
  return { open, prevHigh, prevLow };
}

// The high and low of each week's first day (Monday): growing through the day, then fixed for the week.
function mondayState(c, day, week) {
  const { n } = c;
  const high = nanArray(n), low = nanArray(n), time = nanArray(n);
  let m = 0; // the day candle that opened this bar's week
  for (let i = 0; i < n; i++) {
    const k = day.cidx[i];
    if (i === 0 || week.cidx[i] !== week.cidx[i - 1]) {
      // a chart that starts mid-week can still find Monday among the daily candles
      const from = c.ta.bucketStart(c.bars[i].time, '1W');
      for (m = k; m > 0 && day.candles[m - 1].time >= from; ) m--;
    }
    const d = day.candles[m];
    if (!d) continue;
    high[i] = m < k ? d.high : day.runHigh[i];
    low[i] = m < k ? d.low : day.runLow[i];
    time[i] = d.time;
  }
  return { high, low, time };
}

// Where a time sits on the chart, as a bar number (fractions between bars; before the first bar is negative).
function barOfTime(c, t) {
  const { bars, n, step } = c;
  if (!n) return 0;
  if (t <= bars[0].time) return (t - bars[0].time) / step;
  let lo = 0, hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (bars[mid].time <= t) lo = mid;
    else hi = mid - 1;
  }
  const next = lo + 1 < n ? bars[lo + 1].time - bars[lo].time : step;
  return lo + (t - bars[lo].time) / (next || step);
}

// Short and long names per level; the order here is the original's drawing order (it matters when
// levels with the same price are merged into one label).
const KL_TEXT = {
  intra: ['4H-O', 'P-4H-H', 'P-4H-L', 'P-4H-M', '4H Open', 'Prev 4H High', 'Prev 4H Low', 'Prev 4H Mid'],
  daily: ['DO', 'PDH', 'PDL', 'PDM', 'Daily Open', 'Prev Day High', 'Prev Day Low', 'Prev Day Mid'],
  weekly: ['WO', 'PWH', 'PWL', 'PWM', 'Weekly Open', 'Prev Week High', 'Prev Week Low', 'Prev Week Mid'],
  monthly: ['MO', 'PMH', 'PML', 'PMM', 'Monthly Open', 'Prev Month High', 'Prev Month Low', 'Prev Month Mid'],
  quarterly: ['QO', 'PQH', 'PQL', 'PQM', 'Quarterly Open', 'Prev Quarter High', 'Prev Quarter Low', 'Prev Quarter Mid'],
  yearly: ['YO', 'CYH', 'CYL', 'CYM', 'Yearly Open', 'Current Year High', 'Current Year Low', 'Current Year Mid'],
};
const KL_MONDAY = ['MDAY-H', 'MDAY-L', 'MDAY-M', 'Monday High', 'Monday Low', 'Monday Mid'];
const KL_SESSION = {
  london: ['Lon-H', 'Lon-L', 'Lon-O', 'London High', 'London Low', 'London Open'],
  us: ['NY-H', 'NY-L', 'NY-O', 'New York High', 'New York Low', 'New York Open'],
  asia: ['AS-H', 'AS-L', 'AS-O', 'Asia High', 'Asia Low', 'Asia Open'],
};

function keyLevelDrawings(c, get, reg) {
  const { q, n } = c;
  reg.rank = 5;
  const last = n - 1;
  const lineWidth = { Small: 1, Medium: 2, Large: 3 }[q.klLineSize] || 1;
  const lineStyle = String(q.klLineStyle || 'Solid').toLowerCase();
  const labelSize = { Small: 'small', Medium: 'normal', Large: 'large' }[q.klLabelSize] || 'normal';
  const anchored = q.klStyle === 'Right Anchored';
  const x2 = last + q.klDistance;
  const mergeMap = new Map();
  const drawn = [];

  // One level: a line and its label (and the merge of labels with the same price)
  const level = (price, startX, text, color) => {
    if (!isNum(price)) return;
    const x1 = anchored ? last + q.klAnchor : startX;
    reg.line(n, { x1, y1: price, x2, y2: price, color, width: lineWidth, style: lineStyle });
    const label = reg.label(n, { x: x2, y: price, text, color, position: 'right', size: labelSize });
    drawn.push(label);
    if (!q.klMerge) return;
    const hold = mergeMap.get(price);
    if (hold) {
      hold.text = `${text} / ${hold.text}`;
      hold.color = color;
      label.text = '';
    } else mergeMap.set(price, label);
  };

  const groupColor = (key) => (q.klGlobalColoring ? q.klGlobalColor : q[`${key}Color`]);
  const names = (key, list, offset = 0, shortOffset = 0) => {
    const short = q.klGlobalShort || q[`${key}Short`];
    return (idx) => (short ? list[shortOffset + idx] : list[offset + idx]);
  };

  // The newest candle of a timeframe and the one before it
  const info = (tf) => {
    const h = get(tf);
    const k = h.cidx[last];
    const cur = h.candles[k], prev = h.candles[k - 1];
    if (!cur) return null;
    return { cur, prev, startX: barOfTime(c, cur.time), prevX: prev ? barOfTime(c, prev.time) : NAN, self: h.self };
  };

  // FX sessions
  for (const [key, flag, session, colorKey] of [['london', 'klLondon', 'klLondonSession', 'klLondonColor'], ['us', 'klUS', 'klUSSession', 'klUSColor'], ['asia', 'klAsia', 'klAsiaSession', 'klAsiaColor']]) {
    if (!q[flag]) continue;
    const s = sessionState(c, q[session]);
    const text = (idx) => (q.klGlobalShort || q.klSessionShort ? KL_SESSION[key][idx] : KL_SESSION[key][3 + idx]);
    const sx = barOfTime(c, s.time);
    for (const [idx, price] of [[0, s.high], [1, s.low], [2, s.open]]) if (price > 0) level(price, sx, text(idx), q[colorKey]);
  }

  // 4H
  const intra = q.klIntraOpen || q.klIntraRange || q.klIntraMid ? info('4h') : null;
  if (intra) {
    const t = names('klIntra', KL_TEXT.intra, 4, 0);
    const color = groupColor('klIntra');
    if (q.klIntraOpen) level(intra.cur.open, intra.startX, t(0), color);
    if (q.klIntraRange && intra.prev) {
      level(intra.prev.high, intra.prevX, t(1), color);
      level(intra.prev.low, intra.prevX, t(2), color);
    }
    if (q.klIntraMid && intra.prev) level((intra.prev.low + intra.prev.high) / 2, intra.prevX, t(3), color);
  }

  // Monday range
  if (q.klMondayRange || q.klMondayMid) {
    const day = get('1D'), week = get('1W');
    const m = mondayState(c, day, week);
    const t = names('klMonday', KL_MONDAY, 3, 0);
    const color = groupColor('klMonday');
    const mx = barOfTime(c, m.time[last]);
    if (q.klMondayRange) {
      level(m.high[last], mx, t(0), color);
      level(m.low[last], mx, t(1), color);
    }
    if (q.klMondayMid) level((m.high[last] + m.low[last]) / 2, mx, t(2), color);
  }

  // Daily
  const day = q.klDailyOpen || q.klDailyRange || q.klDailyMid ? info('1D') : null;
  if (day) {
    const t = names('klDaily', KL_TEXT.daily, 4, 0);
    const color = groupColor('klDaily');
    if (q.klDailyOpen) level(day.cur.open, day.startX, t(0), color);
    if (q.klDailyRange && day.prev) {
      level(day.prev.high, day.prevX, t(1), color);
      level(day.prev.low, day.prevX, t(2), color);
    }
    if (q.klDailyMid && day.prev) level((day.prev.low + day.prev.high) / 2, day.prevX, t(3), color);
  }

  // Weekly
  const week = q.klWeeklyOpen || q.klWeeklyRange || q.klWeeklyMid ? info('1W') : null;
  if (week) {
    const t = names('klWeekly', KL_TEXT.weekly, 4, 0);
    const color = groupColor('klWeekly');
    if (q.klWeeklyOpen) level(week.cur.open, week.startX, t(0), color);
    if (q.klWeeklyRange && week.prev) {
      level(week.prev.high, week.prevX, t(1), color);
      level(week.prev.low, week.prevX, t(2), color);
    }
    if (q.klWeeklyMid && week.prev) level((week.prev.low + week.prev.high) / 2, week.prevX, t(3), color);
  }

  // Yearly: the year so far (its low, then high, then open, then mid)
  const year = q.klYearlyOpen || q.klYearlyRange || q.klYearlyMid ? info('12M') : null;
  if (year) {
    const t = names('klYearly', KL_TEXT.yearly, 4, 0);
    const color = groupColor('klYearly');
    if (q.klYearlyRange) {
      level(year.cur.low, year.startX, t(2), color);
      level(year.cur.high, year.startX, t(1), color);
    }
    if (q.klYearlyOpen) level(year.cur.open, year.startX, t(0), color);
    if (q.klYearlyMid) level((year.cur.low + year.cur.high) / 2, year.startX, t(3), color);
  }

  // Quarterly
  const quarter = q.klQuarterlyOpen || q.klQuarterlyRange || q.klQuarterlyMid ? info('3M') : null;
  if (quarter) {
    const t = names('klQuarterly', KL_TEXT.quarterly, 4, 0);
    const color = groupColor('klQuarterly');
    if (q.klQuarterlyOpen) level(quarter.cur.open, quarter.startX, t(0), color);
    if (q.klQuarterlyRange && quarter.prev) {
      level(quarter.prev.high, quarter.prevX, t(1), color);
      level(quarter.prev.low, quarter.prevX, t(2), color);
    }
    if (q.klQuarterlyMid && quarter.prev) level((quarter.prev.low + quarter.prev.high) / 2, quarter.prevX, t(3), color);
  }

  // Monthly: low, high, mid, then open
  const month = q.klMonthlyOpen || q.klMonthlyRange || q.klMonthlyMid ? info('1M') : null;
  if (month) {
    const t = names('klMonthly', KL_TEXT.monthly, 4, 0);
    const color = groupColor('klMonthly');
    if (q.klMonthlyRange && month.prev) {
      level(month.prev.low, month.prevX, t(2), color);
      level(month.prev.high, month.prevX, t(1), color);
    }
    if (q.klMonthlyMid && month.prev) level((month.prev.low + month.prev.high) / 2, month.prevX, t(3), color);
    if (q.klMonthlyOpen) {
      let startX = month.startX;
      // On a weekly chart a month that does not open on a Monday starts one bar earlier
      const weekly = c.step >= 6 * DAY && c.step <= 8 * DAY;
      if (weekly && new Date(month.cur.time * 1000).getUTCDay() !== 1) startX -= 1;
      level(month.cur.open, startX, t(0), color);
    }
  }
  return drawn;
}

// ---------------------------------------------------------------------------------------------
// Part 9: 21EMA cockpit
// ---------------------------------------------------------------------------------------------
// Daily numbers as Pine's request.security(..., 'D') gives them on each chart bar: the finished
// days plus the day still running, with today's close being the chart bar's close.
function cockpitSeries(c, get) {
  const { ta, n, q, close } = c;
  const D = get('1D'), W = get('1W');
  const dc = D.candles;
  const dClose = dc.map((x) => x.close), dLow = dc.map((x) => x.low);
  const atrLen = atLeast1(q.cpAtrLen, 14);
  const ema21 = ta.ema(dClose, 21), ema21Low = ta.ema(dLow, 21), atrD = ta.atr(dc, atrLen);
  const pre = [0];
  for (const v of dClose) pre.push(pre[pre.length - 1] + v);
  const wClose = W.candles.map((x) => x.close);
  const a = 2 / 22;
  const out = { ema21: nanArray(n), ema21Low: nanArray(n), sma50: nanArray(n), atr: nanArray(n), wma10: nanArray(n), atrx: nanArray(n) };
  for (let i = 0; i < n; i++) {
    const k = D.cidx[i];
    const hi = D.runHigh[i], lo = D.runLow[i];
    if (k >= 1 && isNum(ema21[k - 1])) out.ema21[i] = a * close[i] + (1 - a) * ema21[k - 1];
    if (k >= 1 && isNum(ema21Low[k - 1])) out.ema21Low[i] = a * lo + (1 - a) * ema21Low[k - 1];
    if (k >= 49) out.sma50[i] = (pre[k] - pre[k - 49] + close[i]) / 50;
    if (k >= 1 && isNum(atrD[k - 1])) {
      const pc = dClose[k - 1];
      const tr = Math.max(hi - lo, Math.abs(hi - pc), Math.abs(lo - pc));
      out.atr[i] = (atrD[k - 1] * (atrLen - 1) + tr) / atrLen;
    }
    const kw = W.cidx[i];
    if (kw >= 9) {
      let s = close[i] * 10;
      for (let j = 1; j <= 9; j++) s += wClose[kw - j] * (10 - j);
      out.wma10[i] = s / 55;
    }
    const sma = out.sma50[i], at = out.atr[i];
    out.atrx[i] = !isNum(sma) || sma === 0 || !isNum(at) || at <= 0 ? NAN : (close[i] / sma - 1) / (at / close[i]);
  }
  return { ...out, dailyCount: dc.length, dailySelf: D.self, wClose, weekIndex: W.cidx[n - 1] };
}

function cockpitTable(c, s, adr, frames) {
  const { q, n, close } = c;
  const i = n - 1;
  const px = close[i];
  const txt = q.cpTextColor;
  const dist21 = (px - s.ema21[i]) / s.atr[i];
  const dist10w = (px - s.wma10[i]) / s.atr[i];
  const dist50 = (px - s.sma50[i]) / s.atr[i];
  const inZone = (v) => v >= q.cpZoneMin && v <= q.cpZoneMax;
  const cell = (text, color) => ({ text, color, bg: CLEAR });
  const rows = [];
  const add = (label, text, color) => rows.push([cell(label, txt), cell(text, color)]);
  if (q.cpEmptyTop) rows.push([cell('', txt), cell('', txt)]);
  const adrValue = adr[i];
  if (q.cpShowAdr) add('ADR %', `${fmt(adrValue, '0.00')}%`, isNum(adrValue) ? (adrValue >= q.cpAdrMin && adrValue <= q.cpAdrMax ? q.cpAdrOk : q.cpAdrNg) : txt);
  if (q.cpShowZone21) add('ATR 21EMA', fmt(dist21, '0.00'), inZone(dist21) ? q.cp21Ok : q.cp21Ng);
  if (q.cpShowZone10w) add('ATR 10WMA', fmt(dist10w, '0.00'), inZone(dist10w) ? q.cp10wOk : q.cp10wNg);
  if (q.cpShowZone50) add('ATR 50SMA　　　', fmt(dist50, '0.00'), dist50 > 0 && dist50 <= q.cpSma50Max ? q.cp50Ok : q.cp50Ng);
  const low = s.ema21Low[i];
  if (q.cpShowLow) add('21EMA Low', isNum(low) ? fmt(Math.round(low * 100) / 100, '0.' + '0'.repeat(c.digits)) : '-', px < low ? q.cpLowStop : q.cpLowSafe);
  let lowPct = 0;
  if (isNum(low) && px > 0 && low > 0) lowPct = px >= low ? ((px - low) / low) * 100 : ((px - low) / px) * 100;
  if (q.cpShowLowPct) {
    const color = lowPct < 0 ? q.cpPctMinusColor : lowPct <= q.cpPctGood ? q.cpPctGoodColor : lowPct <= q.cpPctWarn ? q.cpPctWarnColor : q.cpPctBadColor;
    add('21EMA Low %', `${fmt(lowPct, '0.00')}%`, color);
  }
  const wt = threeWeeksTight(c, s);
  if (q.cpShow3wt) add('3-Weeks Tight', wt ? 'YES' : '-', wt ? q.cp3wtYes : q.cp3wtNo);
  const ax = s.atrx[i];
  if (q.cpShowAtrx) {
    let color = txt;
    if (ax >= q.cpLvl11) color = '#d72323';
    else if (ax >= q.cpLvl10) color = '#e35044';
    else if (ax >= q.cpLvl9) color = '#e87d60';
    else if (ax >= q.cpLvl8) color = '#f1a06b';
    else if (ax >= q.cpLvl7) color = '#f3c47a';
    add('ATR% 50SMA', fmt(ax, '0.00'), color);
  }
  if (q.cpShowIpo) {
    // How many daily candles the symbol has. With only part of the history we can only say "at least".
    const complete = frames && Array.isArray(frames['1D']) && frames['1D'].length < 490 && !s.dailySelf;
    add('IPO Timer', `${fmt(s.dailyCount / 252, '0.0')}Y${complete ? '' : '+'}`, txt);
  }
  for (let r = 0; r < q.cpEmptyBelow; r++) rows.push([cell('', txt), cell('', txt)]);
  if (q.cpRightPad) for (const row of rows) row.push(cell('', txt));
  return { position: COCKPIT_PLACES[q.cpPosition] || 'top_right', pane: 'price', rows };
}

// The last three weekly closes (this week running) all within the threshold of each other.
function threeWeeksTight(c, s) {
  const k = s.weekIndex;
  if (!(k >= 2)) return false;
  const c0 = c.close[c.n - 1], c1 = s.wClose[k - 1], c2 = s.wClose[k - 2];
  if (!isNum(c0) || !isNum(c1) || !isNum(c2)) return false;
  return (Math.abs(c0 - c1) / c1) * 100 <= c.q.cp3wtThreshold && (Math.abs(c1 - c2) / c2) * 100 <= c.q.cp3wtThreshold;
}

// ---------------------------------------------------------------------------------------------
// Part 10: Confluence engine, and part 11: scored engine
// ---------------------------------------------------------------------------------------------
const GRADES8 = { 8: 'A', 7: 'B', 6: 'C', 5: 'D', 4: 'E', 3: 'F', 2: 'G', 1: 'H' };
const GRADES3 = { 3: 'A', 2: 'B', 1: 'C' };

function confluenceEngine(c, f, reg) {
  const { ta, n, q, close, high, low } = c;
  const buy = zeroArray(n), sell = zeroArray(n);
  if (!q.enableConfluence) return { buy, sell };
  const ema200 = ta.ema(close, atLeast1(q.cfEmaLen, 200));
  const tol = q.cfTolerance;
  const near = (i, level) => isNum(level) && Math.abs(close[i] - level) <= tol * f.atr[i];
  reg.rank = 6;
  let lastBar = NAN;
  let prevBuy = NAN, prevSell = NAN; // the score of the bar before (na on the first bar)
  const color = (base, score) => fade(base, score >= 6 ? 0 : score >= 3 ? 35 : 60);
  for (let i = 0; i < n; i++) {
    const pivotSupport = q.enablePivot && near(i, f.pivot.setup[i] ? f.pivot.stopL[i] : NAN);
    const pivotResist = q.enablePivot && f.pivot.setup[i] && isNum(f.pivot.breakVal[i]) && near(i, f.pivot.breakVal[i]);
    const darvasSupport = q.enableDarvas && near(i, f.darvas.rangeLow[i]);
    const darvasResist = q.enableDarvas && near(i, f.darvas.rangeHigh[i]);
    let klSupport = false, klResist = false;
    if (q.enableKeyLevels) {
      const k = f.kl;
      const sup = (flag, level) => flag && near(i, level[i]) && level[i] <= close[i];
      const res = (flag, level) => flag && near(i, level[i]) && level[i] >= close[i];
      klSupport =
        sup(q.klDailyOpen, k.day.open) || sup(q.klDailyRange, k.day.prevLow) || sup(q.klWeeklyOpen, k.week.open) ||
        sup(q.klWeeklyRange, k.week.prevLow) || sup(q.klMonthlyOpen, k.month.open) || sup(q.klMonthlyRange, k.month.prevLow) ||
        sup(q.klMondayRange, k.monday.low);
      klResist =
        res(q.klDailyOpen, k.day.open) || res(q.klDailyRange, k.day.prevHigh) || res(q.klWeeklyOpen, k.week.open) ||
        res(q.klWeeklyRange, k.week.prevHigh) || res(q.klMonthlyOpen, k.month.open) || res(q.klMonthlyRange, k.month.prevHigh) ||
        res(q.klMondayRange, k.monday.high);
    }
    const rsiSupport = q.enableRsi && (near(i, f.closestSup[i]) || f.rsi[i] <= q.cfRsiOs);
    const rsiResist = q.enableRsi && (near(i, f.closestRes[i]) || f.rsi[i] >= q.cfRsiOb);
    const srsiSupport = q.enableStochRsi && f.srsiK[i] <= q.cfSrsiOs;
    const srsiResist = q.enableStochRsi && f.srsiK[i] >= q.cfSrsiOb;
    const atrSupport = q.enableAtrEma && f.mult[i] <= -q.yellowThreshold;
    const atrResist = q.enableAtrEma && f.mult[i] >= q.yellowThreshold;
    const cockpitZone = q.enableCockpit && f.zone[i];
    const emaBull = close[i] > ema200[i], emaBear = close[i] < ema200[i];
    const buyScore = [pivotSupport, darvasSupport, klSupport, rsiSupport, srsiSupport, atrSupport, cockpitZone, emaBull].filter(Boolean).length;
    const sellScore = [pivotResist, darvasResist, klResist, rsiResist, srsiResist, atrResist, cockpitZone, emaBear].filter(Boolean).length;

    // Fires on the bar the score first reaches the minimum; one cooldown for both sides
    const buyCross = buyScore >= q.cfMinScore && !(prevBuy >= q.cfMinScore);
    const sellCross = sellScore >= q.cfMinScore && !(prevSell >= q.cfMinScore);
    const cooldownOk = !isNum(lastBar) || i - lastBar >= q.cfCooldown;
    const buyTrigger = buyCross && cooldownOk && i < c.closed, sellTrigger = sellCross && cooldownOk && i < c.closed;
    if (buyTrigger || sellTrigger) lastBar = i;
    if (buyTrigger) {
      buy[i] = 1;
      if (q.cfShowLabels)
        reg.label(i, { x: i, y: low[i] - f.atr[i] * 0.5, text: GRADES8[buyScore] || '', position: 'below', bg: color(q.cfBuyColor, buyScore), color: C.black, size: q.cfLabelSize });
    }
    if (sellTrigger) {
      sell[i] = 1;
      if (q.cfShowLabels)
        reg.label(i, { x: i, y: high[i] + f.atr[i] * 0.5, text: GRADES8[sellScore] || '', position: 'above', bg: color(q.cfSellColor, sellScore), color: C.white, size: q.cfLabelSize });
    }
    prevBuy = buyScore;
    prevSell = sellScore;
  }
  return { buy, sell };
}

function scoredEngine(c, f, reg) {
  const { n, q, high, low } = c;
  const buy = zeroArray(n), sell = zeroArray(n);
  if (!q.enableSignal3) return { buy, sell };
  reg.rank = 7;
  let lastBar = NAN, prevBuy = NAN, prevSell = NAN;
  const color = (base, score) => fade(base, score === 3 ? 0 : score === 2 ? 30 : 55);
  const factors = (a, r, s, isBuy) => {
    let text = '';
    if (a) text += isBuy ? 'ATR↓' : 'ATR↑';
    if (r) text += `${text !== '' ? '+' : ''}RSI`;
    if (s) text += `${text !== '' ? '+' : ''}Stoch`;
    return text;
  };
  for (let i = 0; i < n; i++) {
    const aB = f.mult[i] <= -q.s3AtrThreshold, rB = f.rsi[i] <= q.s3RsiOs, sB = f.srsiK[i] <= q.s3SrsiOs;
    const aS = f.mult[i] >= q.s3AtrThreshold, rS = f.rsi[i] >= q.s3RsiOb, sS = f.srsiK[i] >= q.s3SrsiOb;
    const scoreBuy = (aB ? 1 : 0) + (rB ? 1 : 0) + (sB ? 1 : 0);
    const scoreSell = (aS ? 1 : 0) + (rS ? 1 : 0) + (sS ? 1 : 0);
    // Pine: score[1] is na on the first bar, and na < min is false, so no signal on the first bar
    const buyCross = scoreBuy >= q.s3MinScore && prevBuy < q.s3MinScore;
    const sellCross = scoreSell >= q.s3MinScore && prevSell < q.s3MinScore;
    const cooldownOk = !isNum(lastBar) || i - lastBar >= q.s3Cooldown;
    const buyTrigger = buyCross && cooldownOk && i < c.closed, sellTrigger = sellCross && cooldownOk && i < c.closed;
    if (buyTrigger || sellTrigger) lastBar = i;
    if (buyTrigger) {
      buy[i] = 1;
      if (q.s3ShowLabels)
        reg.label(i, { x: i, y: low[i] - f.atr[i] * 0.5, text: c.compact ? GRADES3[scoreBuy] || '' : `${GRADES3[scoreBuy] || ''}\n${factors(aB, rB, sB, true)}`, position: 'below', bg: color(q.s3BuyColor, scoreBuy), color: C.black, size: q.s3LabelSize });
    }
    if (sellTrigger) {
      sell[i] = 1;
      if (q.s3ShowLabels)
        reg.label(i, { x: i, y: high[i] + f.atr[i] * 0.5, text: c.compact ? GRADES3[scoreSell] || '' : `${GRADES3[scoreSell] || ''}\n${factors(aS, rS, sS, false)}`, position: 'above', bg: color(q.s3SellColor, scoreSell), color: C.white, size: q.s3LabelSize });
    }
    prevBuy = scoreBuy;
    prevSell = scoreSell;
  }
  return { buy, sell };
}

// ---------------------------------------------------------------------------------------------
// The indicator
// ---------------------------------------------------------------------------------------------
// Which higher timeframes the switched-on parts need (for p.frames).
function framesNeeded(p) {
  const q = settingsOf(p);
  const chartSec = tfSeconds(p && p.chartTf);
  const below = (sec) => !(chartSec >= sec * 0.97);
  const kl = q.enableKeyLevels;
  const needDay = (kl && (q.klDailyOpen || q.klDailyRange || q.klDailyMid || q.klMondayRange || q.klMondayMid || q.klWeeklyOpen || q.klWeeklyRange || q.klWeeklyMid || q.klMonthlyOpen || q.klMonthlyRange || q.klMonthlyMid || q.klQuarterlyOpen || q.klQuarterlyRange || q.klQuarterlyMid || q.klYearlyOpen || q.klYearlyRange || q.klYearlyMid)) || q.enableCockpit;
  const needWeek = (kl && (q.klWeeklyOpen || q.klWeeklyRange || q.klWeeklyMid || q.klMondayRange || q.klMondayMid)) || q.enableCockpit;
  const needMonth = kl && (q.klMonthlyOpen || q.klMonthlyRange || q.klMonthlyMid || q.klQuarterlyOpen || q.klQuarterlyRange || q.klQuarterlyMid || q.klYearlyOpen || q.klYearlyRange || q.klYearlyMid);
  const list = [];
  if (needDay && below(DAY)) list.push('1D');
  if (needWeek && below(7 * DAY)) list.push('1W');
  if (needMonth && below(30 * DAY)) list.push('1M');
  return list;
}

export default {
  name: 'ATR/EMA + RSI Heatmap + Volume Surge + Structure Pivot (ATR RSI Combo)',
  overlay: false,
  inputs: INPUTS,
  outputs: OUTPUTS,
  frames: framesNeeded,

  calc(bars, p, ta) {
    const n = bars.length;
    const q = settingsOf(p);
    const frames = p && p.frames && typeof p.frames === 'object' ? p.frames : null;
    const given = tfSeconds(p && p.chartTf);
    const step = given > 0 ? given : medianStep(bars);
    const c = {
      ta, bars, n, q, step, digits: priceDigits(bars),
      open: bars.map((b) => b.open), high: bars.map((b) => b.high), low: bars.map((b) => b.low), close: bars.map((b) => b.close),
      chartSymbol: p && p.chartSymbol, tf: (p && p.chartTf) || tfFromSeconds(step),
    };
    // Pine's barstate.isconfirmed: a chart's newest candle can still be open, and the two signal
    // engines only speak once it has closed. (Alerts and the tester decide that for themselves.)
    c.compact = q.phoneView === 'Compact' && onPhone();
    if (c.compact) Object.assign(q, { klGlobalShort: true, klLabelSize: 'Small', klDistance: Math.min(q.klDistance, 14), drvShowHL: false, drvShowProgress: false });
    c.closed = n && p && p.chartTf && ta.barClose(bars[n - 1].time, p.chartTf) > Date.now() / 1000 ? n - 1 : n;
    const get = makeHtf(ta, bars, step, frames);
    const reg = makeRegistry();

    const out = {};
    for (const o of OUTPUTS) out[o.key] = o.signal ? zeroArray(n) : nanArray(n);
    const markers = [];
    const tables = [];
    const lineColors = {};
    if (!n) return { ...out, markers, tables, drawings: { lines: [], boxes: [], labels: [] } };

    // 1  ATR / EMA
    const a = atrPart(c);
    out.sma20 = a.sma20;
    EMAS.forEach(([k], idx) => {
      out[`ema${k}`] = a.emas[idx];
      if (q.enableAtrEma && q[`ema${k}Show`]) lineColors[`ema${k}`] = new Array(n).fill(q[`ema${k}Col`]);
    });
    out.dotPurple = a.dots.purple;
    out.dotYellow = a.dots.yellow;
    out.dotPurpleDown = a.dots.purpleDown;
    out.dotYellowDown = a.dots.yellowDown;
    for (let i = 0; i < n; i++) {
      const t = bars[i].time;
      if (a.dots.purple[i]) markers.push({ time: t, position: 'aboveBar', shape: 'circle', color: C.purple, output: 'dotPurple' });
      if (a.dots.yellow[i]) markers.push({ time: t, position: 'aboveBar', shape: 'circle', color: C.yellow, output: 'dotYellow' });
      if (a.dots.purpleDown[i]) markers.push({ time: t, position: 'belowBar', shape: 'circle', color: fade(C.purple, 40), output: 'dotPurpleDown' });
      if (a.dots.yellowDown[i]) markers.push({ time: t, position: 'belowBar', shape: 'circle', color: fade(C.yellow, 40), output: 'dotYellowDown' });
    }
    if (q.enableAtrEma) tables.push(atrTable(c, a));

    // 2  RSI heatmap
    const rsi = ta.rsi(c.close, atLeast1(q.rsiLength, 14));
    const signal = ta.sma(rsi, atLeast1(q.sigLength, 14));
    let closestSup = nanArray(n), closestRes = nanArray(n);
    if (q.enableRsi) {
      out.rsiLine = rsi;
      out.rsiSignal = signal;
      const bull = tone(q.bullBaseColor), bear = tone(q.bearBaseColor);
      lineColors.rsiLine = rsi.map((v) => gradient(v, 30, 70, bull, bear));
      ({ closestSup, closestRes } = rsiBlocks(c, rsi, signal, reg));
      const obFrom = tone(q.bearBaseColor, 90), obTo = tone(q.bearBaseColor, 0), osFrom = tone(q.bullBaseColor, 0), osTo = tone(q.bullBaseColor, 90);
      for (let i = 0; i < n; i++) {
        if (rsi[i] >= 70) {
          out.mainOverbought[i] = 1;
          markers.push({ time: bars[i].time, position: 'aboveBar', shape: 'square', color: gradient(rsi[i], 70, 100, obFrom, obTo), output: 'mainOverbought' });
        }
        if (rsi[i] <= 30) {
          out.mainOversold[i] = 1;
          markers.push({ time: bars[i].time, position: 'belowBar', shape: 'square', color: gradient(rsi[i], 0, 30, osFrom, osTo), output: 'mainOversold' });
        }
      }
      if (q.showTable) tables.push(rsiTable(c, closestSup, closestRes));
    }

    // 5  Stochastic RSI
    const srsi = stochRsi(c);
    if (q.enableStochRsi) {
      out.srsiK = srsi.k;
      out.srsiD = srsi.d;
      out.srsiUpper = new Array(n).fill(80);
      out.srsiLower = new Array(n).fill(20);
    }
    if (q.enableRsi || q.enableStochRsi) out.midLine = new Array(n).fill(50);

    // 3  Volume surge
    const surge = volumePart(c, reg);

    // 4  Structure pivot
    const pivot = q.enablePivot
      ? structurePivot(c, reg)
      : { setup: new Array(n).fill(false), stopL: nanArray(n), breakVal: nanArray(n), s1st: zeroArray(n), s2nd: zeroArray(n), tp1: zeroArray(n), tp2: zeroArray(n), stop: zeroArray(n), ll: zeroArray(n), counter: zeroArray(n) };
    if (q.enablePivot) {
      out.pv1st = pivot.s1st; out.pv2nd = pivot.s2nd; out.pvTp1 = pivot.tp1; out.pvTp2 = pivot.tp2;
      out.pvStop = pivot.stop; out.pvLL = pivot.ll; out.pvCounter = pivot.counter;
    }

    // 6  Darvas
    const darvas = q.enableDarvas ? darvasPart(c, reg) : { rangeHigh: nanArray(n), rangeLow: nanArray(n), any: zeroArray(n), up: zeroArray(n), down: zeroArray(n), retest: zeroArray(n) };
    if (q.enableDarvas) {
      out.dvAny = darvas.any; out.dvUp = darvas.up; out.dvDown = darvas.down; out.dvRetest = darvas.retest;
    }

    // 7  Chart info
    if (q.enableChartInfo) tables.push(...chartInfoTables(c));

    // 8  Key levels: the lines, and the per bar numbers the confluence engine reads
    let kl = null;
    if (q.enableKeyLevels) {
      keyLevelDrawings(c, get, reg);
      if (q.enableConfluence) {
        const day = get('1D'), week = get('1W');
        kl = { day: perBarLevels(day, bars), week: perBarLevels(week, bars), month: perBarLevels(get('1M'), bars), monday: mondayState(c, day, week) };
      }
    }

    // 9  Cockpit
    let zone = new Array(n).fill(false);
    let cockpit = null;
    if (q.enableCockpit) {
      const s = cockpitSeries(c, get);
      const adr = ta.sma(bars.map((b) => b.high / b.low), atLeast1(q.cpAdrLen, 20)).map((v) => 100 * (v - 1));
      const inZone = (px, ref, at) => {
        const dist = (px - ref) / at;
        return dist >= q.cpZoneMin && dist <= q.cpZoneMax;
      };
      for (let i = 0; i < n; i++) zone[i] = inZone(c.close[i], s.ema21[i], s.atr[i]) || inZone(c.close[i], s.wma10[i], s.atr[i]);
      if (q.cpShowDots) {
        const levels = [[11, q.cpLvl11], [10, q.cpLvl10], [9, q.cpLvl9], [8, q.cpLvl8], [7, q.cpLvl7]];
        const colors = { 11: '#d72323', 10: '#e35044', 9: '#e87d60', 8: '#f1a06b', 7: '#f3c47a' };
        for (let i = 0; i < n; i++) {
          const v = s.atrx[i];
          for (let k = 0; k < levels.length; k++) {
            const [id, lo] = levels[k];
            const hi = k === 0 ? Infinity : levels[k - 1][1];
            if (v >= lo && v < hi) {
              out[`atrx${id}`][i] = 1;
              markers.push({ time: bars[i].time, position: 'aboveBar', shape: 'circle', color: colors[id], output: `atrx${id}` });
            }
          }
        }
      }
      if (q.cpShow3wtMark && threeWeeksTight(c, s)) markers.push({ time: bars[n - 1].time, position: 'aboveBar', shape: 'circle', color: '#2962ff' });
      tables.push(cockpitTable(c, s, adr, frames));
      cockpit = { s, adr };
    }

    // 10 and 11  The two scoring engines
    const f = { atr: a.atr, mult: a.mult, rsi, srsiK: srsi.k, closestSup, closestRes, pivot, darvas, kl, zone };
    const conf = confluenceEngine(c, f, reg);
    out.cfBuy = conf.buy;
    out.cfSell = conf.sell;
    const scored = scoredEngine(c, f, reg);
    out.s3Buy = scored.buy;
    out.s3Sell = scored.sell;

    if (c.compact) {
      const small = phoneTable(c, a, rsi, closestSup, closestRes, cockpit);
      tables.length = 0;
      if (small.rows.length) tables.push(small);
    }

    // Colours and look
    markers.sort((x, y) => x.time - y.time);
    const result = { ...out, markers, tables, lineColors, drawings: reg.out() };
    if (q.enableVolSurge) result.priceBgColors = surge;
    result.styles = { srsiUpper: { width: 1, style: 'dashed' }, srsiLower: { width: 1, style: 'dashed' }, midLine: { width: 1, style: 'dashed' } };
    if (q.enableStochRsi) result.fills = [{ from: 'srsiUpper', to: 'srsiLower', color: 'rgba(33,150,243,0.1)' }];
    if (q.enableRsi) lineColors.rsiSignal = new Array(n).fill(q.sigColor);
    return result;
  },
};
