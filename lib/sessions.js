// Market sessions in their own time zones, so daylight saving moves them on the right dates.
// Weekdays only; exchange holidays are not known here.
export const SESSIONS = [
  { id: "tokyo", name: "Tokyo", tz: "Asia/Tokyo", open: [9, 0], close: [15, 30], color: "#ab47bc" },
  { id: "london", name: "London", tz: "Europe/London", open: [8, 0], close: [16, 30], color: "#42a5f5" },
  { id: "newyork", name: "New York", tz: "America/New_York", open: [9, 30], close: [16, 0], color: "#ffa726" },
];

const fmts = new Map();
function partsFmt(tz) {
  let f = fmts.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    fmts.set(tz, f);
  }
  return f;
}

// Minutes the zone is ahead of UTC at this instant.
function offsetMin(tz, ms) {
  const p = Object.fromEntries(partsFmt(tz).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000);
}

const zonedCache = new Map();
/** UTC milliseconds of a wall-clock time in `tz` (month is 0-based). */
export function zonedToUtc(y, m, d, h, mi, tz) {
  const key = `${tz}|${y}|${m}|${d}|${h}|${mi}`;
  let v = zonedCache.get(key);
  if (v === undefined) {
    const guess = Date.UTC(y, m, d, h, mi);
    v = guess - offsetMin(tz, guess) * 60000;
    const again = guess - offsetMin(tz, v) * 60000;
    if (again !== v) v = again;
    if (zonedCache.size > 20000) zonedCache.clear();
    zonedCache.set(key, v);
  }
  return v;
}

/** Every session open and close between two UTC times (seconds), oldest first. */
export function sessionEvents(fromSec, toSec, sessions = SESSIONS) {
  const out = [];
  const day0 = Math.floor(fromSec / 86400) - 1,
    day1 = Math.floor(toSec / 86400) + 1;
  for (let day = day0; day <= day1; day++) {
    const date = new Date(day * 86400000);
    const wd = date.getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const [y, m, d] = [date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()];
    for (const s of sessions) {
      const open = zonedToUtc(y, m, d, s.open[0], s.open[1], s.tz) / 1000;
      const close = zonedToUtc(y, m, d, s.close[0], s.close[1], s.tz) / 1000;
      if (open >= fromSec && open <= toSec) out.push({ session: s, kind: "open", time: open });
      if (close >= fromSec && close <= toSec) out.push({ session: s, kind: "close", time: close });
    }
  }
  return out.sort((a, b) => a.time - b.time);
}

/** The next session open or close after `nowSec`, e.g. { session: London, kind: "close", time }. */
export function nextSessionEvent(nowSec = Date.now() / 1000) {
  return sessionEvents(nowSec + 1, nowSec + 4 * 86400)[0] || null;
}

/** "3h 12m", "45m", "2d 4h" */
export function fmtWait(sec) {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400),
    h = Math.floor((s % 86400) / 3600),
    m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${Math.max(1, m)}m`;
}
