import { esc, ticker } from "./api.js";
import { newUid } from "./chart.js";

// Chart tabs. A tab is a whole chart setup { id, layout, panes, active }. state.layout / panes /
// active always mean "the current tab", so the rest of the app doesn't know tabs exist.
const $ = (s, el = document) => el.querySelector(s);
const newId = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function initTabs(app) {
  const T = {};
  const state = app.state;
  const strip = $("#chartTabs");
  const els = new Map(); // tab id -> element
  let drag = null;
  let justDragged = false;

  // existing users keep their charts: one tab made from the current layout
  if (!Array.isArray(state.tabs) || !state.tabs.length) {
    state.tabs = [{ id: newId(), layout: state.layout, panes: state.panes, active: state.active ?? 0 }];
    state.activeTab = state.tabs[0].id;
  }
  if (!state.tabs.some((t) => t.id === state.activeTab)) state.activeTab = state.tabs[0].id;
  const current = () => state.tabs.find((t) => t.id === state.activeTab);
  {
    const t = current();
    state.layout = t.layout;
    state.panes = t.panes;
    state.active = t.active ?? 0;
  }

  // What a tab shows: its active chart's ticker and timeframe, plus "+N" for the other charts.
  function labelOf(tab) {
    const live = tab.id === state.activeTab && app.panes.length;
    const cfgs = live ? app.panes.map((p) => p.cfg) : tab.panes;
    const cfg = (live ? app.active?.cfg : cfgs[tab.active]) || cfgs[0];
    if (!cfg) return { key: "", html: "New chart" };
    const more = cfgs.length > 1 ? cfgs.length - 1 : 0;
    return {
      key: `${cfg.symbol}|${cfg.tf}|${more}`,
      title: `${cfg.symbol} · ${cfg.tf}${more ? ` · ${cfgs.length} charts` : ""}`,
      html: `<span class="tk">${esc(ticker(cfg.symbol))}</span><span class="tf">${esc(cfg.tf)}</span>${more ? `<span class="more">+${more}</span>` : ""}`,
    };
  }

  // Called by app.persist(): the current tab always mirrors the live layout.
  T.saveCurrent = () => {
    const t = current();
    if (!t) return;
    if (app.panes.length) {
      state.panes = app.panes.map((p) => p.cfg);
      state.active = Math.max(0, app.panes.indexOf(app.active));
    }
    t.layout = state.layout;
    t.panes = state.panes;
    t.active = state.active;
    T.refresh();
  };

  function makeEl() {
    const el = document.createElement("div");
    el.className = "ctab";
    el.setAttribute("role", "tab");
    el.innerHTML = '<span class="ctab-label"></span><button class="ctab-x" title="Close tab" aria-label="Close tab" tabindex="-1"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17" /></svg></button>';
    return el;
  }

  // Bring the strip in line with state.tabs: new tabs grow in, closed ones shrink out.
  T.refresh = () => {
    const ids = new Set(state.tabs.map((t) => t.id));
    for (const [id, el] of els) {
      if (ids.has(id)) continue;
      els.delete(id);
      el.classList.add("leaving");
      el.style.maxWidth = `${el.offsetWidth}px`;
      void el.offsetWidth;
      el.style.maxWidth = "0px";
      setTimeout(() => el.remove(), 300);
    }
    let prev = null;
    for (const tab of state.tabs) {
      let el = els.get(tab.id);
      const before = prev ? prev.nextSibling : strip.firstChild;
      if (!el) {
        el = makeEl();
        el.dataset.id = tab.id;
        els.set(tab.id, el);
        el.classList.add("entering");
        strip.insertBefore(el, before);
        void el.offsetWidth;
        el.classList.remove("entering");
        setTimeout(() => el.scrollIntoView?.({ inline: "nearest", block: "nearest" }), 0);
      } else if (!drag && before !== el) {
        strip.insertBefore(el, before);
      }
      const lab = labelOf(tab);
      if (el.dataset.key !== lab.key) {
        el.dataset.key = lab.key;
        $(".ctab-label", el).innerHTML = lab.html;
        el.title = lab.title || "";
      }
      el.classList.toggle("active", tab.id === state.activeTab);
      el.setAttribute("aria-selected", tab.id === state.activeTab);
      el.classList.toggle("solo", state.tabs.length === 1);
      prev = el;
    }
  };

  // ---------- switching ----------
  function load(id) {
    const tab = state.tabs.find((t) => t.id === id);
    if (!tab) return;
    for (const p of app.panes) if (p.replay) p.stopReplay();
    for (const p of app.panes) {
      p.loadToken = {}; // a load still in flight must not draw into a removed chart
      p.destroy();
      p.el.remove();
    }
    app.panes = [];
    app.active = null;
    app.setTool("cursor");
    state.activeTab = id;
    state.layout = tab.layout;
    state.panes = tab.panes;
    state.active = tab.active ?? 0;
    app.setLayout(tab.layout, false);
    T.refresh();
    app.persist();
  }
  T.switchTo = (id) => {
    if (id === state.activeTab) return;
    T.saveCurrent();
    load(id);
  };

  // ---------- new / duplicate / close ----------
  const indexOfCurrent = () => state.tabs.findIndex((t) => t.id === state.activeTab);

  // ---------- templates ----------
  // The current tab as it is now, to be able to put it back.
  T.snapshot = () => {
    app.persist();
    const { id, layout, panes, active } = current();
    return { id, setup: structuredClone({ layout, panes, active }) };
  };
  T.replace = (id, setup) => {
    const tab = state.tabs.find((t) => t.id === id);
    if (!tab) return;
    Object.assign(tab, structuredClone(setup));
    if (id === state.activeTab) return load(id);
    T.refresh();
    app.persist();
  };
  T.open = (setup) => {
    T.saveCurrent();
    const tab = { id: newId(), ...structuredClone(setup) };
    state.tabs.splice(indexOfCurrent() + 1, 0, tab);
    load(tab.id);
  };
  // `index`: which chart of the tab
  T.setIndicators = (id, index, list) => {
    const pane = id === state.activeTab ? app.panes[index] : null;
    const cfg = pane ? pane.cfg : state.tabs.find((t) => t.id === id)?.panes[index];
    if (!cfg) return;
    cfg.indicators = structuredClone(list);
    pane?.render(false);
    app.persist();
  };
  T.newChart = () => {
    T.saveCurrent();
    const c = app.active?.cfg || state.panes[0] || {};
    const tab = {
      id: newId(),
      layout: "1",
      panes: [{ symbol: c.symbol || "BINANCE:BTCUSDT", tf: c.tf || "1D", type: c.type || "candles", indicators: [], compare: [] }],
      active: 0,
    };
    state.tabs.splice(indexOfCurrent() + 1, 0, tab);
    load(tab.id);
    app.openSymbolSearch();
  };
  T.duplicate = () => {
    T.saveCurrent();
    const src = current();
    let json = JSON.stringify({ layout: src.layout, panes: src.panes, active: src.active });
    // fresh indicator ids; indicators that read from another one keep pointing at the copy
    for (const ind of src.panes.flatMap((c) => c.indicators || [])) json = json.split(ind.uid).join(newUid());
    const tab = { id: newId(), ...JSON.parse(json) };
    state.tabs.splice(indexOfCurrent() + 1, 0, tab);
    load(tab.id);
  };
  T.close = (id) => {
    if (state.tabs.length < 2) return;
    const i = state.tabs.findIndex((t) => t.id === id);
    if (i < 0) return;
    const wasActive = id === state.activeTab;
    state.tabs.splice(i, 1);
    if (wasActive) load(state.tabs[Math.min(i, state.tabs.length - 1)].id);
    else {
      T.refresh();
      app.persist();
    }
  };

  // ---------- the "+" menu ----------
  let menu = null;
  const closeMenu = () => {
    if (!menu) return;
    menu.remove();
    menu = null;
    $("#tabAdd").classList.remove("open");
  };
  function openMenu() {
    if (menu) return closeMenu();
    const btn = $("#tabAdd");
    menu = document.createElement("div");
    menu.className = "tab-menu";
    menu.setAttribute("role", "menu");
    menu.innerHTML = '<button role="menuitem" data-m="new">New chart<kbd>Alt+T</kbd></button><button role="menuitem" data-m="dup">Duplicate this chart</button>';
    const r = btn.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 220))}px`;
    menu.style.top = `${r.bottom + 6}px`;
    document.body.appendChild(menu);
    btn.classList.add("open");
    menu.onclick = (e) => {
      const m = e.target.closest("[data-m]")?.dataset.m;
      if (!m) return;
      closeMenu();
      if (m === "new") T.newChart();
      else T.duplicate();
    };
  }
  $("#tabAdd").onclick = openMenu;
  document.addEventListener("mousedown", (e) => {
    if (menu && !menu.contains(e.target) && !e.target.closest("#tabAdd")) closeMenu();
  });
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && menu) {
        closeMenu();
        e.stopPropagation();
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyT") {
        e.preventDefault();
        closeMenu();
        T.newChart();
      }
    },
    true,
  );

  // ---------- click, close button, middle click, drag to reorder ----------
  strip.addEventListener("click", (e) => {
    if (justDragged) return;
    const el = e.target.closest(".ctab");
    if (!el || el.classList.contains("leaving")) return;
    if (e.target.closest(".ctab-x")) return T.close(el.dataset.id);
    T.switchTo(el.dataset.id);
  });
  strip.addEventListener("auxclick", (e) => {
    const el = e.target.closest(".ctab");
    if (e.button === 1 && el) {
      e.preventDefault();
      T.close(el.dataset.id);
    }
  });
  strip.addEventListener("mousedown", (e) => {
    if (e.button === 1) e.preventDefault(); // no autoscroll cursor
  });
  strip.addEventListener("pointerdown", (e) => {
    const el = e.target.closest(".ctab");
    if (e.button !== 0 || !el || e.target.closest(".ctab-x") || el.classList.contains("leaving")) return;
    drag = { el, startX: e.clientX, grab: e.clientX - el.getBoundingClientRect().left, on: false, pid: e.pointerId };
  });
  const visibleTabs = () => [...strip.children].filter((x) => !x.classList.contains("leaving"));
  const midOf = (x) => {
    const r = x.getBoundingClientRect();
    return r.left + r.width / 2;
  };
  window.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const d = drag;
    if (!d.on) {
      if (Math.abs(e.clientX - d.startX) < 5) return;
      d.on = true;
      d.el.setPointerCapture?.(d.pid);
      d.el.classList.add("dragging");
    }
    const place = () => {
      d.el.style.transform = "";
      d.el.style.transform = `translateX(${e.clientX - d.grab - d.el.getBoundingClientRect().left}px)`;
    };
    place();
    // swap with a neighbour once the dragged tab's centre passes that neighbour's centre
    for (let guard = 0; guard < 4; guard++) {
      const list = visibleTabs();
      const i = list.indexOf(d.el);
      const mid = midOf(d.el);
      if (list[i - 1] && mid < midOf(list[i - 1])) strip.insertBefore(d.el, list[i - 1]);
      else if (list[i + 1] && mid > midOf(list[i + 1])) strip.insertBefore(d.el, list[i + 1].nextSibling);
      else break;
      place();
    }
  });
  const endDrag = () => {
    const d = drag;
    drag = null;
    if (!d?.on) return;
    d.el.classList.remove("dragging");
    d.el.style.transform = "";
    const order = visibleTabs().map((x) => x.dataset.id);
    state.tabs.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    justDragged = true;
    setTimeout(() => (justDragged = false), 0);
    app.persist();
  };
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);

  T.refresh();
  return T;
}
