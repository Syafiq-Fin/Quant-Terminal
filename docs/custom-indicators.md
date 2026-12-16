# Custom indicator format

**Only add indicators you trust.** An indicator is a JavaScript program, not a formula. The app runs it on your computer (in the server when it starts or saves the file, and in the browser), with the same access to your files and network as the app. The checks below confirm the format and the outputs; they don't make unknown code safe. Add code you wrote, your own agent wrote, or you've read.

A custom indicator is one JavaScript file in the `custom/` folder. Every file follows the same shape, so anyone (or any AI agent) can read, write and share one. Start from `docs/indicator-template.js`.

## The file

```js
export default {
  name: 'RSI with bands',          // shown in the indicator list and the legend
  overlay: false,                  // true: on the price chart. false: its own pane under it
  inputs: [ /* settings people can change */ ],
  outputs: [ /* what gets plotted */ ],
  levels: [30, 70],                // optional: dashed horizontal lines in the indicator's pane
  calc(bars, p, ta) { /* return one array per output */ },
};
```

| Field | Required | What it is |
|---|---|---|
| `name` | Yes | Text, up to 80 characters |
| `calc` | Yes | A function `calc(bars, p, ta)` that returns an object |
| `overlay` | No | `true` (default) draws on the price chart, `false` gives it its own pane |
| `inputs` | No | A list of settings, below. Leave it out for none |
| `outputs` | No | A list of plots, below. Leave it out for one orange line called `value`, or use `[]` if you only draw markers, tables or `vlines` |
| `levels` | No | A list of horizontal lines in the indicator's own pane, each a number or `{ value, label?, color? }` (see below). Drawn dashed in the muted colour unless the user changes them |

## Inputs

Each input is a setting in the indicator's settings box. Its value reaches `calc` as `p.<key>`.

| Field | Required | What it is |
|---|---|---|
| `key` | Yes | A name made of letters, digits and `_`, starting with a letter. Unique in the file |
| `type` | Yes | `int`, `float`, `select`, `source`, `time`, `color`, `bool` or `text` |
| `default` | Yes | The starting value (see below) |
| `label` | No | What the settings box shows. Defaults to the key |
| `min`, `max` | No | Numbers, for `int` and `float` |
| `options` | For `select` | The list of choices, as text |
| `group` | No | Text. Inputs with the same group sit under one small section header in the settings box, in order of first appearance. Inputs with no group come first, with no header |
| `inline` | No | Text. Neighbouring inputs in the same group with the same `inline` text share one row: checkboxes with their labels, compact selects and numbers, colour squares side by side |
| `tooltip` | No | Text. Shows a small (i) after the label; hover it to read the text |

| Type | Default must be |
|---|---|
| `int` | A whole number |
| `float` | A number |
| `select` | One of its `options` |
| `source` | A price field: `close`, `open`, `high`, `low`, `hl2`, `hlc3`, `ohlc4`, `hlcc4` or `volume`. Its key must be `source` (one per indicator), and people can then build it on another indicator's output too |
| `time` | A bar time in seconds, or `0` for "pick a bar on the chart" |
| `color` | A hex colour, like `#2962ff` |
| `bool` | `true` or `false`. It is a checkbox, and `p.<key>` is `true` or `false`. Bool inputs never show in the legend text |
| `text` | A short text (up to 200 characters), like Pine's `input.string()` or `input.symbol()`. It never shows in the legend text |

## Outputs

Each output is one plot. `calc` must return an array for it under the same key.

| Field | Required | What it is |
|---|---|---|
| `key` | Yes | Same rules as an input key. Unique in the file |
| `kind` | No | `line` (default) or `histogram` |
| `label` | No | The name in the legend and colour settings. Defaults to the key |
| `color` | No | A colour. Use hex, like `#2962ff`, so the colour picker in the settings box can show it |
| `lineWidth` | No | 1 to 4, for lines |
| `signal` | No | `true` for an on/off signal (`1` or `0` per bar) that alerts, the tester and the screener can use. It is never drawn as a line and never shows in the legend, so it can't squash the price chart. Draw it with `markers` |
| `overlay` | No | `true` puts this one line on the price chart while the rest stay in the indicator's own pane, like Pine's `force_overlay`. Only for `overlay: false` indicators. If every line with values is on the price chart, the pane isn't made |

## calc(bars, p, ta)

- `bars` is the chart's bars, oldest first: `{ time, open, high, low, close, volume }`, with `time` in seconds (UTC).
- `p` holds your inputs, `p.length` and so on. On a chart, `p.chartSymbol` is its symbol, like `BINANCE:BTCUSDT` or `US:AAPL` and `p.chartTf` the timeframe of `bars`, like `4h` (both missing in alerts and the tester).
- `ta` holds the building blocks: `sma, ema, rma, wma, vwma, hma, dema, tema, alma, linreg, stdev, dev, highest, lowest, change, sum, rsi, atr, tr, crossover, crossunder, macd, supertrend, psar, dmi, source`, and `compute(id, bars, params)` for any of the 91 built-in indicators. They follow the Pine Script `ta.*` formulas. For higher timeframes made from the chart's own bars there are `resample(bars, tf)`, `bucketStart(time, tf)`, `barClose(time, tf)` and `tfSeconds(tf)`.

Return an object with one plain array per output, each exactly as long as `bars`. Use `NaN` (or `null`) where there's no value yet, like the first 13 bars of a 14-bar average. Optional extras:

| Key | What it does |
|---|---|
| `markers` | Arrows or labels on the price chart: `[{ time, position, shape, color, text }]`. `position` is `aboveBar`, `belowBar` or `inBar`; `shape` is `arrowUp`, `arrowDown`, `circle` or `square`. Add `output: 'buy'` to tie a marker to one of your outputs: that output's checkbox and colour on the Style tab then control it |
| `colors` | For a histogram: one hex colour per bar, to colour each column |
| `barColors` | Colours the chart's candles, like Pine's `barcolor()`: one hex colour per bar, or `null` to keep a bar's normal colour. The built-in RSI Candle Colours indicator is an example |
| `lineColors` | A line that changes colour, like Pine's `plot(color = ...)`: `{ outputKey: [one colour per bar, or null] }` |
| `fills` | A shaded band between two lines, like Pine's `fill(p1, p2)`: `[{ from: 'upper', to: 'lower', color: 'rgba(120,123,134,0.36)' }]` |
| `styles` | The script's own line look, `{ outputKey: { width: 1 to 4, style: 'solid' \| 'dashed' \| 'dotted' } }`. Anything the user sets on the Style tab wins |
| `titles` | The price-scale name of each line when `axisLabels` is on, `{ outputKey: 'text' }`. It replaces the output `label` there, so a ShortHand switch can change the names |
| `breaks` | Where a line should stop and restart (a new day, say): one list of `true`/`false` for every line, or `{ outputKey: [...] }` per line |
| `bgColors` | Tints the background behind each bar, like Pine's `bgcolor()`: one colour per bar, or `null` for none. Use a see-through colour such as `rgba(8,153,129,0.08)`. It fills the indicator's own pane (the price chart for `overlay: true`) |
| `tables` | Information boxes, like Pine's `table.new` and `table.cell` on the last bar: `[{ position: 'top_right', rows: [['Stage', { text: '2', color: '#ffffff', bg: '#089981' }]] }]`. A cell is text or `{ text, color?, bg? }` (hex or `rgba()`); cells without colours follow the app's theme. `position` is `top_left`, `top_center`, `top_right`, `middle_left`, `middle_center`, `middle_right`, `bottom_left`, `bottom_center` or `bottom_right` (default `top_right`), inside the indicator's pane. Add `pane: 'price'` to put it on the price chart when the indicator has its own pane. Build it from the newest bar (`bars.length - 1`); it follows replay and the Timeframe setting |
| `vlines` | Vertical lines down the whole price chart, like Pine's `line.new(extend = extend.both)` on one bar: `[{ time: bars[i].time, color: 'rgba(76,175,80,0.5)', width: 1, style: 'dotted' }]`. `width` is 1 to 10, `style` is `solid` (default), `dashed` or `dotted`. `ahead: 12` draws it 12 bars to the right of that bar, for lines past the last one. `custom/mtf-separators.js` uses it |
| `drawings` | Free lines, boxes and text on the price chart, like Pine's `line.new`, `box.new` and `label.new`. See below |
| `priceBgColors` | `bgColors`, but always behind the price chart, for an indicator with its own pane |

On the price chart, a line output with no values at all isn't drawn, so an indicator can offer many optional levels at no cost.

### Drawings

`drawings: { lines, boxes, labels }`, each a list (leave out what you don't use). An `x` is a bar number: `0` is the first bar, `bars.length - 1` the newest, and bigger numbers run on past it, so a script can draw to the right of the candles and the chart leaves room for it. Fractions are fine. A `y` is a price. Colours are hex, `rgba()`, or `'text'`, `'muted'` and `'bg'` to follow the light or dark theme.

| List | Each item |
|---|---|
| `lines` | `{ x1, y1, x2, y2, color, width, style, extend }`. `width` up to 10, `style` `solid`, `dashed` or `dotted`, `extend` `left`, `right` or `both` |
| `boxes` | `{ x1, y1, x2, y2, color, border, borderWidth, borderStyle, extend, text, textColor, size, align }`. `color` fills it (use a see-through one), `border` outlines it. Boxes sit behind the candles |
| `labels` | `{ x, y, text, position, color, bg, size, bold, align }`. `position` is where the text goes from the point: `above`, `below`, `left`, `right` or `center` (default). Leave out `y` to hang it off the bar, over the high or under the low. `bg` gives it a filled tag, `\n` starts a new line, `size` is `tiny`, `small`, `normal`, `large` or `huge`. `shape: 'circle'` or `'square'` draws a dot instead of text |

Build them afresh on every `calc` and return only what should be on screen now (the newest few dozen, not thousands). `custom/smart-money-concepts.js` is a worked example.

### More options for the file

| Field | What it does |
|---|---|
| `axisLabels: true` | Names each line on the price scale with its output `label` ("PDH 61,622") |
| `noAutoscale: true` | The lines don't stretch the price scale (far-away levels stay off screen instead of squashing the chart) |
| `timeframe: '1D'` | The timeframe the indicator starts on when it's added to a chart, like Pine's `security(tickerid, "D", ...)` around every plot. One of `5m`, `15m`, `1h`, `4h`, `1D`, `1W`, `1M`. It only sets the Timeframe choice in the settings box, so people can change it, and `calc` just works on the bars it gets. Alerts and the tester use their own timeframe. `custom/bb-mtf.js` uses it |
| `frames: ['1W', '4h']` | Other timeframes the indicator wants candles of, for a multi-timeframe table. On a chart they reach `calc` as `p.frames['4h']`: up to 500 finished candles, oldest first, `null` if the symbol doesn't have that timeframe, and missing while they load. It can also be a function of the settings, `(p) => (p.showTable ? ['4h'] : [])`, so nothing loads while a table is off. In replay only candles finished by the replayed bar are there. Alerts and the tester have no `p.frames`, so `calc` must work without it.|
| `symbols: ['BINANCE:ETHUSDT']` | Other symbols the indicator wants candles of, on the chart's timeframe, like Pine's `request.security()` on another ticker. Up to 6. They reach `calc` as `p.symbols['BINANCE:ETHUSDT']`: candles oldest first (match them by `time`; the newest can still be running), missing while they load, `null` if there are none. It can also be a function of the settings (which include `chartSymbol`). Alerts and the tester have no `p.symbols` |
| `company: true` | Asks for what the Financials tab knows about this stock or coin. It reaches `calc` as `p.company`: `{ stats: { 'Market cap': '$1.2T' } }`, missing while it loads, `null` if there's nothing. It can also be a function of the settings. Alerts and the tester have no `p.company` |
| input `type: 'color'` | A colour picker in the settings box, like Pine's `input.color()`. Its default is a hex colour like `#2962ff`, and `p.<key>` is the colour |
| input `legend: false` | Keeps that setting out of the legend text, for indicators with many on/off switches |
| "Off" switches | Prefer a `bool` checkbox next to its number (on one `inline` row) over a number where 0 means off. Built-ins like RSI's smoothing use `showMa` plus `maLength`; their calc treats the part as off when the box is unticked or the number is 0, so older saved settings still work |

### Level lines

`levels: [30, 70]` draws two dashed lines. For a named or coloured line, use an object, and mix freely:

```js
levels: [30, { value: 50, label: 'Mid' }, { value: 70, label: 'Overbought', color: '#ef5350' }]
```

| Field | Required | What it is |
|---|---|---|
| `value` | Yes | A number, the price (or indicator) level |
| `label` | No | The name in the settings box. Without one: the highest level is "Upper Band", the lowest "Lower Band", the ones between "Middle Band" (numbered "Middle Band 1", "Middle Band 2" when there are several), and a single level is "Level" |
| `color` | No | A hex colour like `#ef5350`. The default is the theme's muted grey |

`custom/adjustable-ma-structure.js` (a cloud, a line that changes colour, colour inputs), `custom/spacemanbtc-key-levels.js` (many levels, per-line breaks, `axisLabels`) and `custom/weinstein-stages.js` (a dashboard table, a background tint) are worked examples converted from Pine Script.

Only look at bars up to the one you're computing (`i` and before). Looking ahead makes an indicator look better on the chart than it could ever be live.

## The settings box

Every indicator, built-in or custom, opens the same settings box (the gear in the legend) with three tabs:

- **Inputs**: your inputs, laid out by `group` and `inline`, then a Timeframe choice (show the indicator on a higher timeframe).
- **Style**: one row per output with a checkbox to show or hide it, its colour, and for lines a width (1 to 4) and a style (solid, dashed, dotted). A colour the user picks here wins over `lineColors` for that output. Only the things changed from your defaults are saved. Below the outputs:
  - **Levels**: one row per entry of `levels`, with a checkbox to show it, its name, its value, a colour and a line style (Solid, Dashed, Dotted; Dashed by default). Each can be hidden, moved, recoloured and restyled. Saved by level position in `levelStyles`, only for what differs from your defaults.
  - **Display**, the same for every indicator: *Decimals* (Default, or 0 to 8, for the legend numbers and the price-scale labels; ignored for volume-style scales), *Labels on price scale* (default: on for indicators in their own pane or with `axisLabels`, off for the rest), *Values in status line* and *Inputs in status line* (both on by default; the legend keeps the indicator's short name either way). Saved as `display`, only for what differs.
- **Visibility**: checkboxes for Seconds, Minutes, Hours, Days, Weeks and Months. The indicator is drawn only on chart timeframes whose unit is ticked (all are by default). In the legend it is dimmed when it isn't drawn.

The buttons at the bottom: **Defaults** resets inputs, colours, styles, levels, display options and visibility, **Cancel** closes without changes, **Ok** applies.

## Alerts from your indicator (Pine's `alertcondition`)

Alerts watch an indicator's outputs, so an alert signal is just another output: an array that is `1` on a bar where the signal is true and `0` where it isn't. Each Pine `alertcondition(cond, "Buy", ...)` becomes one output like that. [`docs/alert-example.js`](alert-example.js) is a complete one to copy:

```js
outputs: [{ key: 'buy', label: 'Buy signal', kind: 'histogram' }, { key: 'sell', label: 'Sell signal', kind: 'histogram' }],
calc(bars, p, ta) {
  const close = ta.source(bars, 'close');
  const up = ta.crossover(ta.ema(close, p.fast), ta.ema(close, p.slow));
  return { buy: up.map((x) => (x ? 1 : 0)), sell: /* the same for the sell condition */ };
},
```

On the price chart (`overlay: true`), mark these outputs `signal: true` so the 1s and 0s aren't drawn as a line.

Then set the alert:

- **In the app:** Create alert, pick your indicator on the left, choose the output (`buy`), set it to "greater than" Value `0`, and pick "Once per bar close" so it only fires on a finished bar. Set Check to a watchlist to run it on every symbol there.
- **From code:** `POST /api/alerts` (see [`api.md`](api.md)) with your indicator under `indicators` and its output as `key.output`:

```json
{
  "symbol": "BINANCE:BTCUSDT", "tf": "1h",
  "indicators": { "sig": { "id": "custom:alert-example", "params": { "fast": 9, "slow": 21 } } },
  "conditions": [{ "left": "sig.buy", "op": ">", "right": 0 }],
  "trigger": "oncePerBarClose",
  "message": "Buy signal"
}
```

The id is `custom:` plus the file name without `.js`. Plotted values work too: `{ "left": "sig.fast", "op": "crossesAbove", "right": "sig.slow" }`.

## Registering it

Save the file as `custom/<name>.js`. Two ways:

1. **In the app.** Open the Indicator editor tab, paste the code, press Save. It's checked before it's saved.
2. **As a file.** Put it in `custom/` (or ask your AI agent to). The app checks every file when it starts, and the editor tab lists any that failed with the reason.

Every file is checked against this format and run once on test bars. A file that breaks a rule isn't loaded, and the message names each problem, for example:

```
This indicator doesn't follow the format (docs/custom-indicators.md):
- output "upper": calc() returned 99 values, but there are 300 bars. Return one value per bar (NaN where there isn't one)
- input "length": an int input needs a whole-number default
```

Once it's loaded, an indicator works everywhere a built-in one does: on charts, inside other indicators, in the strategy tester, alerts and the screener.
