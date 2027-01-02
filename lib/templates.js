// Saved chart setups: a set of indicators, or a whole chart layout. No page or storage here.
const copy = (v) => JSON.parse(JSON.stringify(v));

// New indicator ids, with indicators that read from another one still pointing at its copy.
export function freshIds(value, indicators, newUid) {
  const ids = new Map(indicators.filter((i) => i.uid).map((i) => [i.uid, newUid()]));
  return JSON.parse(JSON.stringify(value), (key, v) => {
    if (typeof v !== "string") return v;
    if (ids.has(v)) return ids.get(v);
    const [tag, uid, ...rest] = v.split(":");
    return tag === "ind" && ids.has(uid) ? ["ind", ids.get(uid), ...rest].join(":") : v;
  });
}

// What a layout template keeps of the charts on screen. Without symbols it fits any asset.
export function layoutOf({ layout, panes, active }, symbols) {
  return {
    layout: String(layout),
    active: active ?? 0,
    symbols: !!symbols,
    panes: panes.map((cfg) => {
      const p = copy(cfg);
      if (!symbols) {
        delete p.symbol;
        delete p.compare;
      }
      return p;
    }),
  };
}

// The tab a layout template makes. `symbol` fills the charts it didn't keep one for;
// `known(id)` drops indicators that no longer exist.
export function tabFrom(t, symbol, newUid, known = () => true) {
  let skipped = 0;
  const panes = t.panes.map((p) => {
    const all = p.indicators || [];
    const indicators = all.filter((i) => known(i.id));
    skipped += all.length - indicators.length;
    return { ...copy(p), symbol: p.symbol || symbol, compare: p.compare ? [...p.compare] : [], indicators };
  });
  const tab = freshIds({ layout: t.layout, active: t.active ?? 0, panes }, panes.flatMap((p) => p.indicators), newUid);
  return { tab, skipped };
}

// Favourites first, then by name.
export const sorted = (list) => [...list].sort((a, b) => !!b.fav - !!a.fav || a.name.localeCompare(b.name));

// `current` plus `more`; the same id is replaced.
export const merge = (current, more) => [...current.filter((t) => !more.some((m) => m.id === t.id)), ...more];
