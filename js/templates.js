// The Templates screen: save the indicators or the whole layout on screen, as many as you like,
// and load one with a tap.
import { esc, ticker } from "./api.js";
import { newUid } from "./chart.js";
import { listPop, closePop } from "./draw-menu.js";
import { INDICATORS } from "../lib/indicators.js";
import { freshIds, layoutOf, tabFrom, sorted, merge } from "../lib/templates.js";

// Kept under their own key and written at once, read fresh each time, so that another window
// can't write an older list over them.
const KEY = "qt-templates";
export function readTemplates() {
  const raw = localStorage.getItem(KEY);
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch {
    localStorage.setItem(`${KEY}-unreadable`, raw); // keep it rather than write over it
    return [];
  }
}
const write = (list) => localStorage.setItem(KEY, JSON.stringify(list));
export const addTemplates = (more) => write(merge(readTemplates(), more));

const known = (id) => INDICATORS.some((d) => d.id === id);
const nameOf = (ind) => {
  const name = INDICATORS.find((d) => d.id === ind.id)?.name;
  if (!name) return `${ind.id} (gone)`;
  return /\(([^)]+)\)$/.exec(name)?.[1].split(" / ")[0] || name;
};
const LAYOUT_NAMES = { 1: "1 chart", "2v": "2 side by side", "2h": "2 stacked", 3: "3 charts", 4: "4 charts", 6: "6 charts", 8: "8 charts", 16: "16 charts" };
function summary(t) {
  if (t.kind === "ind") return t.indicators.map(nameOf).join(", ");
  const charts = t.panes.map((p) => `${p.symbol ? `${ticker(p.symbol)} ` : ""}${p.tf}`).join(", ");
  const inds = [...new Set(t.panes.flatMap((p) => (p.indicators || []).map(nameOf)))].join(", ");
  return `${LAYOUT_NAMES[t.layout] || t.layout}: ${charts}${inds ? ` · ${inds}` : ""}`;
}

// ---------- what a template holds, taken from the screen ----------
function contentsNow(app, kind, symbols) {
  if (kind === "ind") return { indicators: structuredClone(app.active.cfg.indicators) };
  return layoutOf({ layout: app.state.layout, panes: app.panes.map((p) => p.cfg), active: app.panes.indexOf(app.active) }, symbols);
}

// ---------- loading one ----------
const undo = (run) => ({ label: "Undo", run });

function applyIndicators(app, t) {
  const pane = app.active;
  const good = t.indicators.filter((i) => known(i.id));
  if (!good.length) return app.toast("None of these indicators exist any more.", "err");
  const tab = app.state.activeTab,
    index = app.panes.indexOf(pane),
    before = structuredClone(pane.cfg.indicators);
  app.closeModal();
  app.tabs.setIndicators(tab, index, freshIds(good, good, newUid));
  const gone = t.indicators.length - good.length;
  app.toast(`Loaded "${t.name}"${gone ? ` (${gone} no longer exist)` : ""}`, "", 8000, undo(() => app.tabs.setIndicators(tab, index, before)));
}

function applyLayout(app, t, newTab) {
  const { tab, skipped } = tabFrom(t, app.active.cfg.symbol, newUid, known);
  const note = `${newTab ? "Opened" : "Loaded"} "${t.name}"${skipped ? ` (${skipped} indicators no longer exist)` : ""}`;
  app.closeModal();
  if (newTab) {
    app.tabs.open(tab);
    return app.toast(note);
  }
  const before = app.tabs.snapshot();
  app.tabs.replace(before.id, tab);
  app.toast(note, "", 8000, undo(() => app.tabs.replace(before.id, before.setup)));
}

// ---------- the screen ----------
export function openTemplates(app) {
  const card = app.modal("Templates", "", { foot: " " });
  card.classList.add("tpl-sheet");
  app.onModalClose = () => {
    closePop();
    card.classList.remove("tpl-sheet");
  };
  const body = card.querySelector(".modal-body"),
    foot = card.querySelector(".modal-foot");
  body.innerHTML =
    `<input class="search-in" data-q placeholder="Search" autocomplete="off">` +
    `<div class="tpl-tabs" role="tablist"><button type="button" role="tab" data-kind="ind">Indicators</button><button type="button" role="tab" data-kind="layout">Layouts</button></div>` +
    `<div class="tpl-list"></div>`;
  const q = body.querySelector("[data-q]"),
    list = body.querySelector(".tpl-list");
  let kind = app.templateKind || "ind";

  const draw = () => {
    for (const b of body.querySelectorAll("[data-kind]")) b.setAttribute("aria-selected", b.dataset.kind === kind);
    const term = q.value.trim().toLowerCase();
    const all = readTemplates().filter((t) => t.kind === kind);
    const rows = sorted(all).filter((t) => !term || `${t.name} ${summary(t)}`.toLowerCase().includes(term));
    list.innerHTML = rows.length
      ? rows
          .map(
            (t) =>
              `<div class="tpl-row" data-id="${esc(t.id)}"><button type="button" class="tpl-star${t.fav ? " on" : ""}" data-act="fav" aria-label="Favourite" aria-pressed="${!!t.fav}">${t.fav ? "★" : "☆"}</button><button type="button" class="tpl-main" data-act="apply"><b>${esc(t.name)}</b><span>${esc(summary(t))}</span></button><button type="button" class="tpl-more" data-act="more" data-pop aria-label="More">•••</button></div>`,
          )
          .join("")
      : `<p class="muted tpl-empty">${all.length ? "Nothing matches." : kind === "ind" ? "No indicator templates yet. Set up the indicators on your chart, then save them below." : "No layout templates yet. Arrange your charts, then save them below."}</p>`;
  };

  const footIdle = () => {
    foot.innerHTML = `<button type="button" class="btn primary tpl-big" data-save>${kind === "ind" ? "Save indicator template" : "Save layout template"}</button>`;
    foot.querySelector("[data-save]").onclick = footNaming;
  };

  function footNaming() {
    if (kind === "ind" && !app.active.cfg.indicators.length) return app.toast("Add an indicator to the chart first.");
    foot.innerHTML =
      `<form class="tpl-name"><input class="search-in" data-name placeholder="Template name" maxlength="60" autocomplete="off">` +
      (kind === "layout" ? `<label class="tpl-check"><input type="checkbox" data-symbols> Keep these symbols too</label>` : "") +
      `<div><button type="button" class="btn" data-cancel>Cancel</button><button type="submit" class="btn primary">Save</button></div></form>`;
    const input = foot.querySelector("[data-name]");
    foot.querySelector("[data-cancel]").onclick = footIdle;
    foot.querySelector("form").onsubmit = (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return input.focus();
      const same = readTemplates().find((t) => t.kind === kind && t.name.toLowerCase() === name.toLowerCase());
      if (same && !confirm(`Replace the template "${same.name}"?`)) return;
      save({ id: same?.id || newUid(), kind, name, fav: !!same?.fav, ...contentsNow(app, kind, foot.querySelector("[data-symbols]")?.checked) });
      q.value = "";
      footIdle();
      draw();
    };
    input.focus();
  }

  function save(t) {
    try {
      addTemplates([t]);
    } catch (e) {
      return void app.toast(`Couldn't save the template: ${e.message}`, "err");
    }
    navigator.storage?.persist?.().catch(() => {});
    app.toast(`Saved "${t.name}"`);
  }

  function more(button, t) {
    const items = [["update", "Update with what's on screen"], ["rename", "Rename"], ...(t.kind === "layout" ? [["tab", "Open in a new tab"]] : []), ["delete", "Delete"]];
    listPop(button, items, (what) => {
      if (what === "tab") return applyLayout(app, t, true);
      if (what === "update") {
        if (t.kind === "ind" && !app.active.cfg.indicators.length) return app.toast("There are no indicators on the chart.");
        if (!confirm(`Replace "${t.name}" with what's on screen now?`)) return;
        save({ id: t.id, kind: t.kind, name: t.name, fav: t.fav, ...contentsNow(app, t.kind, t.symbols) });
      }
      if (what === "rename") {
        const name = prompt("New name:", t.name)?.trim();
        if (!name) return;
        addTemplates([{ ...t, name: name.slice(0, 60) }]);
      }
      if (what === "delete") {
        if (!confirm(`Delete the template "${t.name}"?`)) return;
        write(readTemplates().filter((x) => x.id !== t.id));
      }
      draw();
    });
  }

  list.onclick = (e) => {
    const b = e.target.closest("[data-act]");
    const t = b && readTemplates().find((x) => x.id === b.closest("[data-id]").dataset.id);
    if (!t) return;
    if (b.dataset.act === "fav") {
      addTemplates([{ ...t, fav: !t.fav }]);
      draw();
    } else if (b.dataset.act === "more") more(b, t);
    else if (t.kind === "ind") applyIndicators(app, t);
    else applyLayout(app, t, false);
  };
  body.querySelector(".tpl-tabs").onclick = (e) => {
    const k = e.target.closest("[data-kind]")?.dataset.kind;
    if (!k) return;
    kind = app.templateKind = k;
    footIdle();
    draw();
  };
  q.oninput = draw;
  footIdle();
  draw();
}
