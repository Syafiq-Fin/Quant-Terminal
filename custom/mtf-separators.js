// MULTI-TIMEFRAME PERIOD SEPARATORS: a vertical line where each new day, week, month or other
// period starts, and where the next few will start. Original by sbtnc (v1.0), with the future lines of
// the later Pine v6 version, under the Mozilla Public License 2.0 (https://mozilla.org/MPL/2.0/).
// Converted to a Quant Terminal indicator.
//
// Up to four separators at once. One only shows on charts with a smaller timeframe than its own,
// so the 1-day lines disappear on a daily chart while the weekly and monthly ones stay.
//
// The original asks TradingView when each market's trading day starts. This one knows: crypto
// 00:00 UTC, US stocks 9:30 New York, forex 17:00 New York, CME futures 18:00 New York, Indian
// stocks 9:15 Kolkata, and 00:00 UTC for anything else. On daily and longer charts each bar's own
// date decides, whatever the Reference and Timezone settings say.
//
// The original places future lines by the clock, so on a stock chart they land in closed hours. This
// one learns from the last weeks of bars when the market trades and counts only the bars to come.
// Holidays ahead are not known.

const DAY = 86400;
// Timeframe choices: [title, unit, how many, seconds]. Months count as 28 days, so a 1-month
// separator never shows on a monthly chart.
const FRAMES = [
  ...[5, 10, 15, 30].map((n) => [`${n} seconds`, "s", n, n]),
  ...[1, 2, 3, 5, 10, 15, 30].map((n) => [`${n} minute${n > 1 ? "s" : ""}`, "m", n, n * 60]),
  ...[1, 2, 3, 4, 6, 8, 12].map((n) => [`${n} hour${n > 1 ? "s" : ""}`, "m", n * 60, n * 3600]),
  ["1 day", "D", 1, DAY],
  ["1 week", "W", 1, 7 * DAY],
  ...[1, 3, 6, 12].map((n) => [`${n} month${n > 1 ? "s" : ""}`, "M", n, n * 28 * DAY]),
];
const ZONES = [
  "UTC", "Exchange",
  "Africa/Cairo", "Africa/Johannesburg", "Africa/Lagos", "Africa/Nairobi", "Africa/Tunis",
  "America/Argentina/Buenos_Aires", "America/Bogota", "America/Caracas", "America/Chicago", "America/Denver",
  "America/El_Salvador", "America/Juneau", "America/Lima", "America/Los_Angeles", "America/New_York",
  "America/Mexico_City", "America/Phoenix", "America/Santiago", "America/Sao_Paulo", "America/Toronto",
  "America/Vancouver", "Asia/Almaty", "Asia/Ashgabat", "Asia/Bahrain", "Asia/Bangkok", "Asia/Dubai",
  "Asia/Chongqing", "Asia/Colombo", "Asia/Ho_Chi_Minh", "Asia/Hong_Kong", "Asia/Istanbul", "Asia/Jakarta",
  "Asia/Jerusalem", "Asia/Karachi", "Asia/Kathmandu", "Asia/Kolkata", "Asia/Kuwait", "Asia/Manila",
  "Asia/Muscat", "Asia/Nicosia", "Asia/Qatar", "Asia/Riyadh", "Asia/Seoul", "Asia/Shanghai",
  "Asia/Singapore", "Asia/Taipei", "Asia/Tehran", "Asia/Tokyo", "Asia/Yangon", "Atlantic/Reykjavik",
  "Australia/Adelaide", "Australia/Brisbane", "Australia/Perth", "Australia/Sydney", "Europe/Amsterdam",
  "Europe/Athens", "Europe/Belgrade", "Europe/Berlin", "Europe/Bratislava", "Europe/Brussels",
  "Europe/Bucharest", "Europe/Budapest", "Europe/Copenhagen", "Europe/Dublin", "Europe/Helsinki",
  "Europe/Madrid", "Europe/Malta", "Europe/Moscow", "Europe/Lisbon", "Europe/London", "Europe/Luxembourg",
  "Europe/Oslo", "Europe/Paris", "Europe/Riga", "Europe/Rome", "Europe/Stockholm", "Europe/Tallinn",
  "Europe/Vilnius", "Europe/Warsaw", "Europe/Zurich", "Pacific/Auckland", "Pacific/Chatham",
  "Pacific/Fakaofo", "Pacific/Honolulu", "Pacific/Norfolk",
];

// Where a market is and when its trading day starts, in minutes after midnight there.
function marketOf(symbol = "") {
  const [ex, t = ""] = String(symbol).split(":");
  if (ex === "US") return { tz: "America/New_York", start: 9 * 60 + 30 };
  if (ex === "FX" || ex === "OANDA") return { tz: "America/New_York", start: 17 * 60 };
  if (ex === "CME") return { tz: "America/New_York", start: 18 * 60 };
  if (/\.(NS|BO)$/.test(t)) return { tz: "Asia/Kolkata", start: 9 * 60 + 15 };
  return { tz: "UTC", start: 0 };
}

// Seconds a time zone is ahead of UTC. Clocks only change on the hour, so one answer per hour is kept.
const offsets = new Map();
const formats = new Map();
function offset(tz, t) {
  if (tz === "UTC") return 0;
  const hour = Math.floor(t / 3600), key = `${tz}|${hour}`;
  let v = offsets.get(key);
  if (v === undefined) {
    if (!formats.has(tz))
      formats.set(tz, new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }));
    const at = hour * 3600;
    const p = Object.fromEntries(formats.get(tz).formatToParts(new Date(at * 1000)).map((x) => [x.type, +x.value]));
    v = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000 - at;
    if (offsets.size > 100000) offsets.clear();
    offsets.set(key, v);
  }
  return v;
}

// Which period a moment belongs to. A trading day that starts in the afternoon (forex, futures)
// belongs to the next date, so Sunday evening counts as Monday.
function periodOf(t, unit, n, { tz, start }) {
  if (unit === "s") return Math.floor(t / n);
  const local = t + offset(tz, t);
  const evening = start >= 720;
  const day = Math.floor((local + (evening ? DAY - start * 60 : 0)) / DAY);
  if (unit === "m") {
    const opened = day * DAY + start * 60 - (evening ? DAY : 0);
    return day * 100000 + Math.floor((local - opened) / 60 / n);
  }
  if (unit === "D") return day;
  if (unit === "W") return Math.floor((day + 3) / 7); // weeks start on Monday
  const d = new Date(day * DAY * 1000);
  return Math.floor((d.getUTCFullYear() * 12 + d.getUTCMonth()) / n);
}

// The chart's bar size: the most common gap between its latest bars.
function barSize(bars) {
  const count = new Map();
  for (let i = Math.max(1, bars.length - 300); i < bars.length; i++) {
    const gap = bars[i].time - bars[i - 1].time;
    if (gap > 0) count.set(gap, (count.get(gap) || 0) + 1);
  }
  const step = [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] || 0;
  return step >= 28 * DAY ? Math.max(1, Math.round(step / (30.4 * DAY))) * 28 * DAY : step;
}

// The times of the bars to come, at most MAX_AHEAD of them.
const MAX_AHEAD = 500, WEEK = 7 * DAY;
function nextBars(bars, step, symbol) {
  const last = bars.at(-1).time, out = [];
  if (step >= 28 * DAY) {
    const d = new Date(last * 1000), months = step / (28 * DAY);
    for (let k = 1; k <= MAX_AHEAD; k++) out.push(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k * months, 1) / 1000);
    return out;
  }
  const market = step >= DAY ? { tz: "UTC", start: 0 } : marketOf(symbol);
  // A moment's place in the week, in the market's own time so clock changes don't move it.
  const slot = Math.max(step, 900);
  const place = (t) => Math.floor(((t + offset(market.tz, t)) % WEEK) / slot);
  // Up to four whole weeks of bars show when it trades: a place seen in at least half of them.
  const weeks = WEEK % step ? 0 : Math.min(4, Math.floor((last + step - bars[0].time) / WEEK));
  const seen = new Map();
  for (let i = bars.length - 1; i >= 0 && weeks; i--) {
    const week = Math.floor((last - bars[i].time) / WEEK);
    if (week >= weeks) break;
    const k = place(bars[i].time);
    seen.set(k, (seen.get(k) || new Set()).add(week));
  }
  // With less than a week of bars (1-minute charts), only weekends are skipped, and not for crypto.
  const nonStop = step > DAY || !/^(US|FX|OANDA|CME|YAHOO|NSE):/.test(symbol || "");
  const weekday = (t) => (periodOf(t, "D", 1, market) + 3) % 7 < 5;
  const trades = (t) => (weeks ? (seen.get(place(t))?.size || 0) * 2 >= weeks : nonStop || weekday(t));
  for (let t = last + step, tries = 0; out.length < MAX_AHEAD && tries < 20000; t += step, tries++) if (trades(t)) out.push(t);
  return out;
}

const rgba = (hex, alpha) => {
  const n = parseInt(String(hex).slice(1, 7), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
};

const SEPARATORS = [
  { on: true, frame: "1 day", color: "#4caf50", width: 1, style: "Dotted" },
  { on: true, frame: "1 week", color: "#ff9800", width: 1, style: "Solid" },
  { on: true, frame: "1 month", color: "#ff5252", width: 2, style: "Solid" },
  { on: false, frame: "12 months", color: "#2196f3", width: 3, style: "Solid" },
];

export default {
  name: "Multi-Timeframe Period Separators (MTF Separators)",
  overlay: true,
  inputs: [
    ...SEPARATORS.flatMap((s, k) => [
      { key: `on${k + 1}`, label: `Line ${k + 1}`, type: "bool", default: s.on, group: "Separators", inline: `#${k + 1}` },
      { key: `frame${k + 1}`, label: "Every", type: "select", options: FRAMES.map((f) => f[0]), default: s.frame, legend: false, group: "Separators", inline: `#${k + 1}` },
      { key: `lookback${k + 1}`, label: "Show last", type: "int", default: 50, min: 1, max: 500, legend: false, group: "Separators", inline: `#${k + 1}` },
    ]),
    ...SEPARATORS.flatMap((s, k) => [
      { key: `color${k + 1}`, label: `Line ${k + 1}`, type: "color", default: s.color, group: "Style", inline: `#${k + 1}` },
      { key: `width${k + 1}`, label: `Line ${k + 1} width`, type: "int", default: s.width, min: 1, max: 10, legend: false, group: "Style", inline: `#${k + 1}` },
      { key: `style${k + 1}`, label: "Style", type: "select", options: ["Solid", "Dashed", "Dotted"], default: s.style, legend: false, group: "Style", inline: `#${k + 1}` },
    ]),
    { key: "opacity", label: "Opacity %", type: "int", default: 50, min: 5, max: 100, legend: false, group: "Style" },
    { key: "reference", label: "Reference", type: "select", options: ["Session", "Day"], default: "Session", legend: false, group: "Preferences", tooltip: "Session starts each day when the market's trading day starts: 17:00 New York for forex, 9:30 New York for US stocks, 00:00 UTC for crypto. Day starts it at midnight in the timezone below." },
    { key: "timezone", label: "Timezone", type: "select", options: ZONES, default: "Exchange", legend: false, group: "Preferences", tooltip: "Only used when Reference is Day: whose midnight starts the day. Exchange is the market's own timezone." },
    { key: "future", label: "Future lines", type: "int", default: 3, min: 0, max: 20, legend: false, group: "Preferences", tooltip: "How many coming period starts to draw for each line, to the right of the last candle (up to 500 candles ahead). 0 draws none." },
  ],
  outputs: [],
  calc(bars, p) {
    const n = bars.length, step = barSize(bars);
    if (!step) return { vlines: [] };
    let market = marketOf(p.chartSymbol);
    if (p.reference === "Day") market = { tz: p.timezone === "Exchange" ? market.tz : p.timezone, start: 0 };
    if (step >= DAY) market = { tz: "UTC", start: 0 }; // daily and longer bars are stamped with their date
    const vlines = [];
    const times = bars.map((b) => b.time);
    const last = times[n - 1];
    if (p.future > 0) times.push(...nextBars(bars, step, p.chartSymbol));
    for (let k = 1; k <= 4; k++) {
      const [, unit, count, seconds] = FRAMES.find((f) => f[0] === p[`frame${k}`]) || [];
      if (!p[`on${k}`] || !(seconds > step)) continue;
      // Compare the last second of each bar, so a period that starts inside a bar marks that bar.
      const found = [], coming = [];
      let before = null;
      for (let i = 0; i < times.length && (i < n || coming.length < p.future); i++) {
        const end = Math.min(times[i] + step, i + 1 < times.length ? times[i + 1] : Infinity);
        const now = periodOf(Math.max(times[i], end - 1), unit, count, market);
        if (before !== null && now > before) i < n ? found.push({ time: times[i] }) : coming.push({ time: last, ahead: i - n + 1 });
        before = now;
      }
      const color = rgba(p[`color${k}`], Math.min(100, p.opacity) / 100);
      const width = Math.max(1, Math.min(10, Math.round(p[`width${k}`]) || 1));
      for (const at of [...found.slice(-Math.max(1, p[`lookback${k}`])), ...coming])
        vlines.push({ ...at, color, width, style: p[`style${k}`].toLowerCase() });
    }
    return { vlines };
  },
};
