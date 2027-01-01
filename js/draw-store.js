// Drawings have their own storage key, are written at once, and only what a window actually
// changed is applied to what is saved. So an older window can't wipe newer drawings.
const KEY = "qt-drawings";
import { STYLE_KEYS } from "../lib/draw-style.js";
const FIELDS = ["id", "type", "points", "text", "name", "locked", ...STYLE_KEYS];
const clean = (d) => Object.fromEntries(FIELDS.filter((k) => d[k] !== undefined).map((k) => [k, d[k]]));
const copy = (v) => JSON.parse(JSON.stringify(v));

// `current` with the difference between `from` and `to` applied, matched by id.
export function applyChange(current, from, to) {
  const before = new Map(from.map((d) => [d.id, JSON.stringify(clean(d))]));
  const kept = new Set(to.map((d) => d.id));
  const out = current.filter((d) => !before.has(d.id) || kept.has(d.id));
  for (const d of to) {
    if (before.get(d.id) === JSON.stringify(clean(d))) continue; // not touched here
    const at = out.findIndex((x) => x.id === d.id);
    if (at < 0) out.push(clean(d));
    else out[at] = clean(d);
  }
  return out;
}

export function readAll() {
  const raw = localStorage.getItem(KEY);
  if (!raw) return {};
  try {
    return JSON.parse(raw) || {};
  } catch {
    localStorage.setItem(`${KEY}-unreadable`, raw); // keep it rather than write over it
    return {};
  }
}

export const getDrawings = (symbol) => copy(readAll()[symbol] || []);

// Apply one change to one symbol. Returns what that symbol held before and after.
export function changeDrawings(symbol, from, to) {
  const all = readAll();
  const before = all[symbol] || [];
  const after = applyChange(before, from, to);
  if (after.length) all[symbol] = after;
  else delete all[symbol];
  localStorage.setItem(KEY, JSON.stringify(all));
  return { before, after };
}

// Drawings saved by the earlier version move to the new key once. The old copy is left in place.
export function migrate(old) {
  if (localStorage.getItem(KEY) === null && old && Object.keys(old).length) localStorage.setItem(KEY, JSON.stringify(old));
}

// ---------- backup file ----------
export const backupText = () => JSON.stringify({ kind: "drawings-backup", version: 1, drawings: readAll() });

// Adds what's in a backup (same id = replaced). Nothing is removed. Returns how many were read.
export function restoreBackup(text, types) {
  const data = JSON.parse(text);
  if (data?.kind !== "drawings-backup" || typeof data.drawings !== "object") throw new Error("That isn't a drawings backup.");
  const all = readAll();
  let count = 0;
  for (const [symbol, list] of Object.entries(data.drawings)) {
    if (!Array.isArray(list)) continue;
    const good = list.filter(
      (d) => d && typeof d.id === "string" && types.has(d.type) && Array.isArray(d.points) && d.points.length &&
        d.points.every((p) => Number.isFinite(p?.time) && Number.isFinite(p?.price)),
    );
    if (!good.length) continue;
    all[symbol] = applyChange(all[symbol] || [], [], good);
    count += good.length;
  }
  localStorage.setItem(KEY, JSON.stringify(all));
  return count;
}
