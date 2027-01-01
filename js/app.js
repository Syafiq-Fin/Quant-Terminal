import { api, download, esc, ticker, exchange } from "./api.js";
import { KINDS, POPULAR, rank } from "./symbol-catalog.js";
import * as drawStore from "./draw-store.js";
import { mathFor } from "../lib/draw-math.js";
import { WEB, customUrl, onAlert } from "./transport.js";
import { ChartPane, CHART_TYPES, newUid } from "./chart.js";
import { TOOLS, TOOL_BY_ID } from "./drawings.js";
import {
  INDICATORS,
  BY_ID,
  registerIndicator,
  compute,
  levelList,
} from "../lib/indicators.js";
import { parseTf, normTf, keepTf, toCsv, MAX_BARS } from "../lib/series.js";
import { LOOK_DEFAULTS } from "../lib/look.js";
import { initPanels } from "./panels.js";
import { attachGlider } from "./glide.js";
import { initTabs } from "./tabs.js";
import { initFloatBar } from "./floatbar.js";
import { initQuickBox } from "./quickbox.js";
import { initPhone, isPhone } from "./phone.js";

// The looks in the look menu (the button at the bottom of the right-hand rail). Colours and
// layout live in css/app.css under [data-look]; Glass is the plain stylesheet.
const LOOKS = [
  { id: "glass", theme: "dark", name: "Glass dark", colors: ["#131718", "#14aa7d", "#e02244"] },
  { id: "glass", theme: "light", name: "Glass light", colors: ["#ffffff", "#089981", "#f23645"] },
  { id: "midnight", theme: "dark", name: "Midnight", colors: ["#101a33", "#5b9dff", "#3ddc97"], font: "Manrope:wght@400;500;600;700;800" },
  { id: "daylight", theme: "light", name: "Daylight", colors: ["#ffffff", "#0b5cff", "#ee4b2b"], font: "Hanken+Grotesk:wght@400;500;600;700;800" },
  { id: "blackout", theme: "dark", name: "Blackout", colors: ["#000000", "#f2f2f2", "#00d084"], font: "IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans+Condensed:wght@400;500;600;700" },
  { id: "ocean", theme: "dark", name: "Ocean Depths", colors: ["#1a2332", "#35a4a4", "#4fd1b0"], font: "Open+Sans:wght@400;500;600;700" },
  { id: "sunset", theme: "dark", name: "Sunset Boulevard", colors: ["#1d2f38", "#f4a261", "#5ec8a8"], font: "Poppins:wght@400;500;600;700" },
  { id: "forest", theme: "dark", name: "Forest Canopy", colors: ["#1a2a19", "#a4ac86", "#8fd36b"], font: "Source+Sans+3:wght@400;500;600;700" },
  { id: "minimal", theme: "dark", name: "Modern Minimalist", colors: ["#263138", "#9db0c0", "#4cc38a"], font: "Roboto:wght@400;500;700" },
  { id: "golden", theme: "dark", name: "Golden Hour", colors: ["#2b2420", "#f4a900", "#9ccf5a"], font: "Nunito:wght@400;500;600;700" },
  { id: "arctic", theme: "light", name: "Arctic Frost", colors: ["#fafafa", "#4a6fa5", "#1f8f7a"], font: "Noto+Sans:wght@400;500;600;700" },
  { id: "desert", theme: "light", name: "Desert Rose", colors: ["#fbf4ee", "#b0705f", "#4f8a6a"], font: "Work+Sans:wght@400;500;600;700" },
  { id: "tech", theme: "dark", name: "Tech Innovation", colors: ["#1e1e1e", "#2a7bff", "#19e6d0"], font: "Space+Grotesk:wght@400;500;600;700" },
  { id: "botanical", theme: "light", name: "Botanical Garden", colors: ["#f5f3ed", "#4a7c59", "#3f8f5a"], font: "Karla:wght@400;500;600;700" },
  { id: "galaxy", theme: "dark", name: "Midnight Galaxy", colors: ["#1f1530", "#8f82e6", "#5fe0b5"], font: "Outfit:wght@400;500;600;700" },
];

const $ = (s, el = document) => el.querySelector(s);
const TF_QUICK = ["1m", "5m", "15m", "30m", "1h", "4h", "1D", "1W", "1M"];
const LAYOUTS = { 1: 1, "2v": 2, "2h": 2, 3: 3, 4: 4, 6: 6, 8: 8, 16: 16 };
const DEFAULT_WATCHLISTS = {
  Main: [
    "BINANCE:BTCUSDT",
    "BINANCE:ETHUSDT",
    "BINANCE:SOLUSDT",
    "US:AAPL",
    "US:NVDA",
    "US:SPY",
    "US:QQQ",
    "FX:EURUSD",
  ],
};

class App {
  constructor() {
    this.panes = [];
    this.active = null;
    this.tool = "cursor";
    this.prices = {};
    this.priceListeners = new Set();
    this.saveTimer = null;
    this.undoStack = [];
    this.redoStack = [];
  }

  async init() {
    let state = {};
    try {
      state = await api.get("/api/state");
    } catch {
      /* first run */
    }
    drawStore.migrate(state.drawings);
    delete state.drawings; // they live in draw-store.js now
    this.state = {
      layout: "1",
      panes: [
        {
          symbol: "BINANCE:BTCUSDT",
          tf: "1D",
          type: "candles",
          indicators: [
            { uid: newUid(), id: "ema", params: { length: 21 } },
            { uid: newUid(), id: "rsi", params: {} },
          ],
        },
      ],
      watchlists: DEFAULT_WATCHLISTS,
      activeWatchlist: "Main",
      settings: {},
      paper: null,
      strategies: {},
      ...state,
    };
    this.settings = {
      theme: "dark",
      volume: true,
      bars: 3000,
      utc: false,
      stayInDrawMode: false,
      syncCrosshair: false,
      quickBox: true,
      centreLast: 0,
      ...this.state.settings,
    };
    this.state.settings = this.settings;
    this.applyLook(false);
    await this.loadCustomIndicators();
    this.tabs = initTabs(this);
    this.buildToolbar();
    this.buildDrawbar();
    this.floatbar = initFloatBar(this);
    this.setTool("cursor");
    this.setLayout(this.state.layout, false);
    this.panels = initPanels(this);
    this.quickbox = initQuickBox(this);
    this.bindKeys();
    this.listenAlerts();
    this.showAccount();
    initPhone(this);
    this.checkHealth();
    setInterval(() => this.checkHealth(), 60000);
    this.watchSaving();
  }

  // Only what this window changes gets saved, and changes from other windows are picked up.
  watchSaving() {
    // what is really in storage (on a first visit, nothing), so that everything else gets written
    let stored = {};
    try { stored = JSON.parse(localStorage.getItem("qt-state")) || {}; } catch { /* unreadable */ }
    this.savedJson = {};
    for (const k of Object.keys(this.state)) if (k in stored) this.savedJson[k] = JSON.stringify(this.state[k]);
    addEventListener("pagehide", () => this.flush());
    document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && this.flush());
    addEventListener("storage", (e) => {
      if (e.key === "qt-drawings" || e.key === null) for (const p of this.panes) p.showDrawings();
      if (e.key !== "qt-state" || !e.newValue) return;
      const lists = JSON.parse(e.newValue).watchlists;
      if (!lists || JSON.stringify(lists) === JSON.stringify(this.state.watchlists)) return;
      this.state.watchlists = lists;
      this.savedJson.watchlists = JSON.stringify(lists);
      if (!lists[this.state.activeWatchlist]) this.state.activeWatchlist = Object.keys(lists)[0];
      this.panels?.onWatchlistsChanged();
    });
  }

  // ---------- persistence ----------
  persist() {
    this.state.panes = this.panes.map((p) => p.cfg);
    this.state.active = this.panes.indexOf(this.active);
    this.tabs?.saveCurrent();
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 400);
  }
  flush() {
    clearTimeout(this.saveTimer);
    if (!this.savedJson) return;
    const changed = {};
    for (const [k, v] of Object.entries(this.state)) {
      const json = JSON.stringify(v);
      if (json === this.savedJson[k]) continue;
      changed[k] = v;
      this.savedJson[k] = json;
    }
    if (!Object.keys(changed).length) return;
    api.put("/api/state", changed).catch((e) => {
      for (const k of Object.keys(changed)) delete this.savedJson[k]; // try again next time
      this.toast(`Couldn't save: ${e.message}`, "err");
    });
  }
  getDrawings(symbol) {
    return drawStore.getDrawings(symbol);
  }
  // `base`: what the chart held before this change. Every drawing change comes through here,
  // so this is where undo history is kept.
  saveDrawings(symbol, items, base) {
    let step;
    try {
      step = drawStore.changeDrawings(symbol, base, items);
    } catch (e) {
      return void this.toast(`Couldn't save the drawing: ${e.message}`, "err");
    }
    if (JSON.stringify(step.before) !== JSON.stringify(step.after)) {
      this.undoStack.push({ symbol, ...step });
      if (this.undoStack.length > 100) this.undoStack.shift();
      this.redoStack = [];
    }
    for (const p of this.panes) if (p.drawSymbol === symbol) p.showDrawings();
    navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear it
  }

  openDrawingBackup() {
    const card = this.modal(
      "Backup drawings",
      `<p class="muted">Drawings are kept only in this browser. Save a file now and then, or to move them to another phone or computer.</p>
      <div class="backup-row"><button type="button" class="btn" id="bkSave">Save backup file</button><button type="button" class="btn" id="bkLoad">Restore from file</button></div>
      <input type="file" id="bkFile" accept=".json,application/json" hidden>`,
    );
    card.querySelector("#bkSave").onclick = () =>
      download(`drawings-${new Date().toISOString().slice(0, 10)}.json`, drawStore.backupText(), "application/json");
    const file = card.querySelector("#bkFile");
    card.querySelector("#bkLoad").onclick = () => file.click();
    file.onchange = async () => {
      try {
        const n = drawStore.restoreBackup(await file.files[0].text(), new Set(Object.keys(TOOL_BY_ID)));
        for (const p of this.panes) p.showDrawings();
        this.closeModal();
        this.toast(`Restored ${n} drawing${n === 1 ? "" : "s"}.`);
      } catch (e) {
        this.toast(e instanceof SyntaxError ? "That file can't be read." : e.message, "err");
      }
    };
  }

  // Ctrl+Z / Ctrl+Y (Cmd on Mac), or the arrows on the drawing toolbar.
  undoDrawing(redo = false) {
    const from = redo ? this.redoStack : this.undoStack;
    const step = from.pop();
    if (!step) return this.toast(redo ? "Nothing to redo." : "Nothing to undo.");
    (redo ? this.undoStack : this.redoStack).push(step);
    drawStore.changeDrawings(step.symbol, redo ? step.before : step.after, redo ? step.after : step.before);
    let shown = false;
    for (const p of this.panes)
      if (p.drawSymbol === step.symbol) {
        p.drawings.temp = null;
        p.showDrawings();
        shown = true;
      }
    if (!shown) this.toast(`${redo ? "Redid" : "Undid"} a drawing change on ${ticker(step.symbol)}.`);
  }

  // ---------- custom indicators ----------
  async loadCustomIndicators() {
    try {
      const list = await api.get("/api/custom");
      for (const c of list) await this.importCustom(c.file, c.mtime);
    } catch {
      /* none */
    }
  }
  async importCustom(file, v = Date.now()) {
    try {
      const mod = await import(customUrl(file, v));
      return registerIndicator({
        ...mod.default,
        id: `custom:${file.replace(/\.js$/, "")}`,
      });
    } catch (e) {
      this.toast(
        `Custom indicator ${file} failed to load: ${e.message}`,
        "err",
      );
      return null;
    }
  }

  // ---------- layout ----------
  setLayout(layout, save = true) {
    const count = LAYOUTS[layout] || 1;
    this.state.layout = String(layout);
    const grid = $("#grid");
    grid.dataset.count = count;
    const cols = {
      1: "1fr",
      2: layout === "2h" ? "1fr" : "1fr 1fr",
      3: "2fr 1fr",
      4: "1fr 1fr",
      6: "1fr 1fr 1fr",
      8: "1fr 1fr 1fr 1fr",
      16: "repeat(4, 1fr)",
    }[count];
    const rows = {
      1: "1fr",
      2: layout === "2h" ? "1fr 1fr" : "1fr",
      3: "1fr 1fr",
      4: "1fr 1fr",
      6: "1fr 1fr",
      8: "1fr 1fr",
      16: "repeat(4, 1fr)",
    }[count];
    grid.style.gridTemplateColumns = cols;
    grid.style.gridTemplateRows = rows;
    const cfgs = this.panes.length
      ? this.panes.map((p) => p.cfg)
      : this.state.panes;
    while (this.panes.length > count) this.panes.pop().destroy();
    const tfs = ["1D", "4h", "1h", "15m", "1W", "5m", "30m", "2h"];
    for (let i = 0; i < count; i++) {
      if (this.panes[i]) continue;
      const el = document.createElement("div");
      el.className = "pane";
      grid.appendChild(el);
      const base = cfgs[i] || {
        ...structuredClone(cfgs[0] || {}),
        tf: tfs[i % tfs.length],
        indicators: [],
      };
      const pane = new ChartPane(this, el, base);
      this.panes.push(pane);
      pane.load();
    }
    [...grid.children].forEach((el) => {
      if (!this.panes.some((p) => p.el === el)) el.remove();
    });
    if (count === 3) this.panes[0].el.style.gridRow = "span 2";
    else if (this.panes[0]) this.panes[0].el.style.gridRow = "";
    this.setActive(
      this.panes[Math.min(this.state.active ?? 0, count - 1)] || this.panes[0],
    );
    $("#layoutSel").value = this.state.layout;
    this.quickbox?.sync();
    if (save) this.persist();
  }

  setActive(pane) {
    if (!pane || this.active === pane) return;
    this.active?.el.classList.remove("active");
    this.active = pane;
    pane.el.classList.add("active");
    this.syncToolbar();
    this.quickbox?.sync();
    this.panels?.onActiveChange?.();
  }

  onPaneLoaded(pane) {
    if (pane === this.active) {
      this.syncToolbar();
      this.panels?.onActiveChange?.();
    }
  }

  // ---------- toolbar ----------
  buildToolbar() {
    const tfBox = $("#tfButtons");
    this.drawTfButtons();
    tfBox.onclick = (e) => {
      const tf = e.target.dataset.tf;
      if (tf) this.setTf(tf);
    };
    attachGlider(tfBox, "button.active", "pill");
    attachGlider($("#bottomTabs"), "[data-tab].active", "line");
    attachGlider($("#sideRail .rail-top"), "button.active", "pill");
    tfBox.oncontextmenu = (e) => {
      const tf = e.target.dataset.custom && e.target.dataset.tf;
      if (!tf) return;
      e.preventDefault();
      this.state.customTfs = (this.state.customTfs || []).filter((t) => t !== tf);
      this.drawTfButtons();
      this.persist();
    };
    $("#tfCustom").onkeydown = (e) => {
      if (e.key !== "Enter") return;
      try {
        const tf = normTf(e.target.value);
        this.state.customTfs = keepTf(this.state.customTfs || [], tf, TF_QUICK);
        this.drawTfButtons();
        this.setTf(tf);
        e.target.value = "";
        e.target.blur();
      } catch (err) {
        this.toast(err.message, "err");
      }
    };
    $("#chartType").innerHTML = CHART_TYPES.map(
      ([v, l]) => `<option value="${v}">${l}</option>`,
    ).join("");
    $("#chartType").onchange = (e) => {
      this.active.cfg.type = e.target.value;
      this.active.render(true);
      this.persist();
    };
    $("#symbolBtn").onclick = () => this.openSymbolSearch();
    $("#indicatorsBtn").onclick = () => this.openIndicatorPicker();
    $("#compareBtn").onclick = () =>
      this.openSymbolSearch(
        "",
        (sym) => {
          this.active.cfg.compare.push(sym);
          this.persist();
          this.active.load({ keepView: true });
        },
        "Compare with…",
      );
    $("#layoutSel").onchange = (e) => this.setLayout(e.target.value);
    $("#syncSymbol").checked = !!this.settings.syncSymbol;
    $("#syncSymbol").onchange = (e) => {
      this.settings.syncSymbol = e.target.checked;
      this.persist();
    };
    $("#replayBtn").onclick = () => {
      if (this.active.replay) return this.active.stopReplay();
      this.setTool("replay-pick");
      this.toast("Click the bar you want replay to start from.");
    };
    $("#alertBtn").onclick = () => this.panels.openAlertDialog();
    $("#logBtn").onclick = () => {
      this.active.cfg.log = !this.active.cfg.log;
      this.active.render(false);
      this.syncToolbar();
      this.persist();
    };
    $("#snapBtn").onclick = () =>
      this.active
        .screenshot()
        .toBlob((b) =>
          download(
            `${ticker(this.active.cfg.symbol)}-${this.active.cfg.tf}.png`,
            b,
          ),
        );
    $("#csvBtn").onclick = () => this.exportCsv();
    $("#themeBtn").onclick = () => this.openLookMenu();
    $("#settingsBtn").onclick = () => this.openSettings();
  }

  // The look: Glass (dark or light) or one of the fixed looks, which bring their own light or dark.
  applyLook(redraw = true) {
    const s = this.settings;
    const look = LOOKS.find((l) => l.id === s.look && (l.theme === s.theme || l.id !== "glass")) || LOOKS[s.theme === "light" ? 1 : 0];
    s.look = look.id;
    s.theme = look.theme;
    const root = document.documentElement;
    root.dataset.theme = look.theme;
    if (look.id === "glass") delete root.dataset.look;
    else root.dataset.look = look.id;
    let font = document.getElementById("lookFont");
    if (look.font && !font) {
      font = document.createElement("link");
      font.id = "lookFont";
      font.rel = "stylesheet";
      document.head.appendChild(font);
    }
    if (font) font.href = look.font ? `https://fonts.googleapis.com/css2?family=${look.font}&display=swap` : "";
    if (!redraw) return;
    this.panes.forEach((p) => p.applyTheme());
    this.panels.onTheme?.();
    // the new font arrives a moment later: redraw the chart labels once it has
    document.fonts?.ready.then(() => this.panes.forEach((p) => p.applyTheme()));
  }

  openLookMenu() {
    const btn = $("#themeBtn");
    if (this.lookMenu) return this.closeLookMenu();
    const menu = (this.lookMenu = document.createElement("div"));
    menu.className = "tab-menu look-menu";
    menu.setAttribute("role", "menu");
    const cur = LOOKS.findIndex((l) => l.id === this.settings.look && l.theme === this.settings.theme);
    menu.innerHTML = LOOKS.map(
      (l, i) =>
        `<button role="menuitemradio" aria-checked="${i === cur}" data-i="${i}" class="${i === cur ? "on" : ""}"><span class="look-sw">${l.colors.map((c) => `<i style="background:${c}"></i>`).join("")}</span>${l.name}</button>`,
    ).join("");
    document.body.appendChild(menu);
    const r = btn.getBoundingClientRect();
    const w = menu.offsetWidth, h = menu.offsetHeight;
    const left = r.left - w - 8 > 8 ? r.left - w - 8 : Math.max(8, Math.min(r.left, innerWidth - w - 8));
    const top = r.left - w - 8 > 8 ? Math.max(8, r.bottom - h) : Math.max(8, r.top - h - 8);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    btn.classList.add("open");
    btn.setAttribute("aria-expanded", "true");
    menu.querySelector(".on")?.focus();
    menu.onclick = (e) => {
      const b = e.target.closest("[data-i]");
      if (!b) return;
      const l = LOOKS[b.dataset.i];
      this.settings.look = l.id;
      this.settings.theme = l.theme;
      this.closeLookMenu();
      this.applyLook();
      this.persist();
    };
    menu.onkeydown = (e) => {
      const items = [...menu.querySelectorAll("button")];
      const i = items.indexOf(document.activeElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
      }
    };
    this.lookAway = (e) => {
      if (e.type === "keydown" ? e.key === "Escape" : !menu.contains(e.target) && !btn.contains(e.target)) {
        if (e.type === "keydown") { e.stopPropagation(); btn.focus(); }
        this.closeLookMenu();
      }
    };
    document.addEventListener("mousedown", this.lookAway);
    document.addEventListener("keydown", this.lookAway, true);
  }

  closeLookMenu() {
    if (!this.lookMenu) return;
    this.lookMenu.remove();
    this.lookMenu = null;
    const btn = $("#themeBtn");
    btn.classList.remove("open");
    btn.setAttribute("aria-expanded", "false");
    document.removeEventListener("mousedown", this.lookAway);
    document.removeEventListener("keydown", this.lookAway, true);
  }

  syncToolbar() {
    const p = this.active;
    if (!p) return;
    $("#symbolLabel").textContent = ticker(p.cfg.symbol);
    $("#symbolBtn").title =
      `${p.cfg.symbol} — change symbol (or just start typing)`;
    document
      .querySelectorAll("#tfButtons button")
      .forEach((b) => b.classList.toggle("active", b.dataset.tf === p.cfg.tf));
    $("#tfCustom").placeholder = TF_QUICK.includes(p.cfg.tf) ? "7m" : p.cfg.tf;
    $("#tfCustom").classList.toggle("on", !TF_QUICK.includes(p.cfg.tf));
    $("#chartType").value = p.cfg.type;
    $("#logBtn").classList.toggle("on", !!p.cfg.log);
    $("#replayBtn").classList.toggle("on", !!p.replay);
    this.tabs?.refresh();
  }

  drawTfButtons() {
    const valid = (t) => { try { return parseTf(t) && true; } catch { return false; } };
    const custom = (this.state.customTfs || []).filter(valid).map(
      (t) => `<button data-tf="${t}" data-custom="1" title="Right-click to remove">${t}</button>`,
    );
    const box = $("#tfButtons"); // the sliding highlight also lives in here, so only swap the buttons
    box.querySelectorAll("button").forEach((b) => b.remove());
    box.insertAdjacentHTML("afterbegin", [...TF_QUICK.map((t) => `<button data-tf="${t}">${t}</button>`), ...custom].join(""));
    this.syncToolbar();
  }

  setTf(tf) {
    this.active.cfg.tf = tf;
    this.active.load();
    this.syncToolbar();
    this.persist();
  }

  setSymbol(sym, pane = this.active) {
    const targets = this.settings.syncSymbol ? this.panes : [pane];
    for (const p of targets) {
      p.cfg.symbol = sym;
      p.cfg.compare = p.cfg.compare.filter((s) => s !== sym);
      p.load();
    }
    this.syncToolbar();
    this.persist();
    if (isPhone()) this.panels?.closeSheets(); // the panel covers the chart that was just picked
  }

  buildDrawbar() {
    const bar = $("#drawbar");
    bar.innerHTML =
      TOOLS.map(
        (t, i) =>
          `${i === 1 ? "<hr>" : ""}<button data-tool="${t.id}" title="${t.label}"><svg viewBox="0 0 24 24">${t.icon}</svg></button>`,
      ).join("") +
      '<hr><button data-act="magnet" class="magnet"><svg viewBox="0 0 24 24"><path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4zM6 8h4M14 8h4"/></svg><i></i></button>' +
      '<button data-act="undo" title="Undo drawing change (Ctrl+Z)"><svg viewBox="0 0 24 24"><path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"/></svg></button>' +
      '<button data-act="redo" title="Redo drawing change (Ctrl+Y)"><svg viewBox="0 0 24 24"><path d="M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3"/></svg></button>' +
      '<hr><button data-act="alert" title="Alert when price crosses the selected line"><svg viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 20h4"/></svg></button>' +
      '<button data-act="delete" title="Delete selected drawing (Delete key)"><svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>' +
      '<button data-act="clear" title="Remove all drawings on this symbol"><svg viewBox="0 0 24 24"><path d="M5 5l14 14M19 5L5 19"/></svg></button>' +
      '<button data-act="backup" title="Back up or restore drawings"><svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg></button>' +
      '<button data-act="star" class="star" title="Show / hide the floating drawing bar"><svg viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9 6.8 19.7l1-5.9-4.3-4.1 5.9-.8z"/></svg></button>';
    bar.onclick = (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.tool)
        this.setTool(this.tool === b.dataset.tool ? "cursor" : b.dataset.tool);
      if (b.dataset.act === "star") this.floatbar.toggle();
      if (b.dataset.act === "undo") this.undoDrawing();
      if (b.dataset.act === "magnet") this.cycleMagnet();
      if (b.dataset.act === "backup") this.openDrawingBackup();
      if (b.dataset.act === "redo") this.undoDrawing(true);
      if (b.dataset.act === "alert") this.alertOnSelectedDrawing();
      if (b.dataset.act === "delete" && !this.active.deleteSelectedDrawing())
        this.toast("Click a drawing first to select it.");
      if (
        b.dataset.act === "clear" &&
        confirm(`Remove every drawing on ${ticker(this.active.cfg.symbol)}?`)
      )
        this.active.clearDrawings();
    };
    this.syncMagnet();
    this.setTool("cursor");
  }

  // Snap new points to candle prices: off, weak (only when close), strong (always).
  cycleMagnet() {
    const next = { off: "weak", weak: "strong", strong: "off" }[this.settings.magnet || "off"];
    this.settings.magnet = next;
    this.persist();
    this.syncMagnet();
    this.toast({ off: "Magnet off", weak: "Weak magnet: snaps when close to a candle price", strong: "Strong magnet: always snaps to candle prices" }[next]);
  }
  syncMagnet() {
    const b = document.querySelector("#drawbar .magnet");
    if (!b) return;
    const mode = this.settings.magnet || "off";
    b.classList.toggle("active", mode !== "off");
    b.querySelector("i").textContent = mode === "strong" ? "2" : mode === "weak" ? "1" : "";
    b.title = `Magnet: ${mode} (tap to change)`;
  }

  setTool(tool) {
    this.tool = tool;
    document
      .querySelectorAll("#drawbar [data-tool], #floatBar [data-tool]")
      .forEach((b) => b.classList.toggle("active", b.dataset.tool === tool));
    for (const p of this.panes) {
      // a half-placed drawing doesn't carry over to another tool
      if (p.drawings.temp && p.drawings.temp.type !== tool) {
        p.drawings.temp = null;
        p.drawings.update();
      }
      p.setInteractive(tool === "cursor");
    }
    document.body.style.cursor = tool === "cursor" ? "" : "crosshair";
  }

  // ---------- modals ----------
  modal(title, bodyHtml, { foot = "", wide = false } = {}) {
    this.onModalClose?.(); // a screen opened over another one closes it properly
    this.onModalClose = null;
    const card = $("#modalCard");
    card.style.width = wide ? "min(780px, 96vw)" : "";
    card.innerHTML = `<div class="modal-head"><span>${esc(title)}</span><button data-close title="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div><div class="modal-body">${bodyHtml}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ""}`;
    $("#modal").classList.remove("hidden");
    card.querySelector("[data-close]").onclick = () => this.closeModal();
    $("#modal").onmousedown = (e) => {
      if (e.target.id === "modal") this.closeModal();
    };
    return card;
  }
  closeModal() {
    this.onModalClose?.();
    this.onModalClose = null;
    $("#modal").classList.add("hidden");
    $("#modalCard").innerHTML = "";
  }

  // Suggestions before anything is typed, every match from the first letter, and a button on each
  // row to add it to the watchlist. `addOnly`: opened from the watchlist, so a tap adds and stays.
  openSymbolSearch(initial = "", onPick = null, title = "Symbol search", { addOnly = false, onAdd = null } = {}) {
    const card = this.modal(
      title,
      `<input class="search-in" id="symQ" type="search" placeholder="Type a name: b, gold, eur…" autocomplete="off" autocorrect="off" spellcheck="false" value="${esc(initial)}"><div class="sym-kinds">${KINDS.map(([k, l]) => `<button type="button" data-kind="${k}" class="${k === "all" ? "on" : ""}">${l}</button>`).join("")}</div><div class="list sym-list" id="symList"></div>`,
    );
    card.classList.add("sym-card");
    const q = card.querySelector("#symQ"),
      list = card.querySelector("#symList"),
      body = card.querySelector(".modal-body");
    let kind = "all", sel = 0, shown = [], extra = [], limit = 60, timer;
    const listName = () => (this.state.watchlists?.[this.state.activeWatchlist] ? this.state.activeWatchlist : Object.keys(this.state.watchlists || {})[0]);
    const saved = () => this.state.watchlists?.[listName()] || [];
    const remember = (sym) => {
      try {
        localStorage.setItem("qt-recent-symbols", JSON.stringify([sym, ...recent().filter((x) => x !== sym)].slice(0, 8)));
      } catch { /* private browsing: no recents */ }
    };
    const recent = () => {
      try { return JSON.parse(localStorage.getItem("qt-recent-symbols")) || []; } catch { return []; }
    };
    const toggle = (sym) => {
      const name = listName();
      if (!name) return;
      const rows = this.state.watchlists[name];
      const at = rows.indexOf(sym);
      if (at < 0) rows.push(sym);
      else rows.splice(at, 1);
      this.persist();
      this.toast(`${ticker(sym)} ${at < 0 ? "added to" : "removed from"} ${name}`);
      onAdd?.();
      draw();
    };
    const pick = (sym) => {
      if (!sym) return;
      remember(sym);
      if (addOnly) return toggle(sym);
      this.closeModal();
      if (onPick) onPick(sym);
      else this.setSymbol(sym);
    };
    const row = (r, i) => {
      const has = saved().includes(r.symbol);
      return `<div class="item ${i === sel ? "sel" : ""}" data-i="${i}"><span class="sym-main"><b>${esc(ticker(r.symbol))}</b> <span class="muted">${esc(r.name || "")}</span></span><span class="meta">${esc(r.type || "")}</span><button type="button" class="sym-add ${has ? "on" : ""}" data-add="${i}" title="${has ? "Remove from watchlist" : "Add to watchlist"}" aria-label="${has ? "Remove from watchlist" : "Add to watchlist"}">${has ? "✓" : "+"}</button></div>`;
    };
    // the rows on screen, in groups; `shown` is the same rows in one list, for the keyboard
    const draw = () => {
      const typed = q.value.trim();
      const rows = this.catalogRows || [];
      const volumes = this.catalogVolumes || new Map();
      let groups;
      if (typed) {
        const hits = rank(rows, typed, kind, volumes);
        const have = new Set(hits.map((r) => r.symbol));
        const more = extra.filter((r) => !have.has(r.symbol) && kind === "all");
        groups = [[`${hits.length + more.length} found`, [...hits, ...more]]];
      } else {
        const by = new Map(rows.map((r) => [r.symbol, r]));
        const info = (s) => by.get(s) || { symbol: s, name: "", type: "" };
        const fits = (r) => kind === "all" || r.kind === kind;
        const old = recent().map(info).filter(fits);
        const had = new Set(old.map((r) => r.symbol));
        const top = POPULAR.map((s) => by.get(s)).filter((r) => r && fits(r) && !had.has(r.symbol));
        const seen = new Set([...old, ...top].map((r) => r.symbol));
        const rest = rank(rows, "", kind, volumes).filter((r) => !seen.has(r.symbol));
        groups = [["Recent", old], ["Popular", top], [kind === "all" || kind === "spot" || kind === "perp" ? "Most traded" : "More", rest]];
      }
      shown = [];
      let html = "";
      for (const [head, items] of groups) {
        const part = items.slice(0, Math.max(0, limit - shown.length));
        if (!part.length) continue;
        html += `<div class="group">${esc(head)}</div>` + part.map((r) => row(r, shown.push(r) - 1)).join("");
      }
      const total = groups.reduce((n, g) => n + g[1].length, 0);
      if (total > shown.length) html += '<button type="button" class="btn sym-more" data-more>Show more</button>';
      if (!shown.length)
        html = !this.catalogRows
          ? '<div class="group">Loading assets…</div>'
          : typed
            ? `<div class="item" data-raw="1"><span>Open <b>${esc(typed.toUpperCase())}</b></span><span class="meta">press Enter</span></div>`
            : '<div class="group">Nothing here yet</div>';
      list.innerHTML = html;
    };
    const fresh = () => { sel = 0; limit = 60; body.scrollTop = 0; draw(); };
    // coins that only other exchanges list aren't in the catalogue, so ask the search as well
    const lookFurther = async () => {
      const v = q.value.trim();
      if (v.length < 2) return;
      let found = [];
      try { found = await api.search(v); } catch { return; }
      if (q.value.trim() === v) { extra = found; draw(); }
    };
    q.oninput = () => {
      clearTimeout(timer);
      extra = [];
      fresh();
      timer = setTimeout(lookFurther, 300);
    };
    q.onkeydown = (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        sel = Math.max(0, Math.min(sel + (e.key === "ArrowDown" ? 1 : -1), shown.length - 1));
        draw();
        list.querySelector(".item.sel")?.scrollIntoView({ block: "nearest" });
        e.preventDefault();
      }
      if (e.key === "Enter") {
        pick(shown[sel]?.symbol || q.value.trim().toUpperCase());
      }
    };
    card.querySelector(".sym-kinds").onclick = (e) => {
      const b = e.target.closest("[data-kind]");
      if (!b) return;
      kind = b.dataset.kind;
      card.querySelectorAll("[data-kind]").forEach((x) => x.classList.toggle("on", x === b));
      fresh();
    };
    list.onclick = (e) => {
      if (e.target.closest("[data-more]")) { limit += 100; return draw(); }
      const add = e.target.closest("[data-add]");
      if (add) return toggle(shown[Number(add.dataset.add)].symbol);
      const it = e.target.closest(".item");
      if (!it) return;
      pick(it.dataset.raw ? q.value.trim().toUpperCase() : shown[Number(it.dataset.i)].symbol);
    };
    body.onscroll = () => {
      if (body.scrollTop + body.clientHeight > body.scrollHeight - 200 && list.querySelector("[data-more]")) {
        limit += 100;
        draw();
      }
    };
    draw();
    // on a phone the keyboard would cover the suggestions: it opens when the box is tapped
    if (!isPhone() || initial) {
      q.focus();
      q.setSelectionRange(q.value.length, q.value.length);
    }
    this.loadCatalog().then(() => list.isConnected && draw());
    if (initial) lookFurther();
  }

  // Loaded once per visit; volumes arrive after, to order the lists by what's traded most.
  loadCatalog() {
    this.catalogLoad ||= (async () => {
      const rows = await api.catalog();
      if (!rows.length) throw new Error("empty");
      this.catalogRows = rows;
      api.get("/api/screener")
        .then((list) => { this.catalogVolumes = new Map(list.map((r) => [r.symbol || `BINANCE:${r.ticker}`, r.volume])); })
        .catch(() => {});
    })().catch(() => {
      this.catalogLoad = null; // try again next time
      this.catalogRows ||= [];
    });
    return this.catalogLoad;
  }

  openIndicatorPicker() {
    const card = this.modal(
      "Indicators",
      `<input class="search-in" id="indQ" placeholder="Search ${INDICATORS.length} indicators…" autocomplete="off"><div class="list" id="indList"></div>`,
      {
        foot: '<span class="hint-text" style="margin-right:auto">No limit per chart. Write your own in the Indicator editor tab.</span><button class="btn" data-new>New custom indicator</button>',
      },
    );
    const q = card.querySelector("#indQ"),
      list = card.querySelector("#indList");
    const draw = () => {
      const term = q.value.trim().toLowerCase();
      const groups = {};
      for (const d of INDICATORS) {
        if (
          term &&
          !`${d.name} ${d.id} ${d.group}`.toLowerCase().includes(term)
        )
          continue;
        (groups[d.group || "Other"] ||= []).push(d);
      }
      list.innerHTML = Object.entries(groups)
        .sort(([g1], [g2]) => (g2 === "Quant (bonus)") - (g1 === "Quant (bonus)"))
        .map(
          ([g, ds]) =>
            `<div class="group ${g === "Quant (bonus)" ? "gold-text" : ""}">${esc(g)}</div>${ds.map((d) => `<div class="item" data-id="${esc(d.id)}"><span>${esc(d.name)}</span><span class="meta">${d.overlay ? "on price" : "own pane"}</span></div>`).join("")}`,
        )
        .join("");
    };
    q.oninput = draw;
    list.onclick = (e) => {
      const it = e.target.closest("[data-id]");
      if (!it) return;
      const uid = this.active.addIndicator(it.dataset.id);
      const anchor = (BY_ID[it.dataset.id].inputs || []).find((i) => i.type === "time");
      if (anchor) {
        this.closeModal();
        this.pickAnchor(this.active, uid, anchor.key);
      } else this.toast(`Added ${BY_ID[it.dataset.id].name}`);
    };
    card.querySelector("[data-new]").onclick = () => {
      this.closeModal();
      this.panels.showSide("editor");
    };
    draw();
    q.focus();
  }

  /** Wait for a click on the chart and anchor indicator `uid` there (Anchored VWAP). Escape keeps the current anchor. */
  pickAnchor(pane, uid, key) {
    this.pendingAnchor = { pane, uid, key };
    this.setTool("anchor-pick");
    this.toast("Click the bar to anchor it to.");
  }

  openIndicatorSettings(pane, ind) {
    const def = BY_ID[ind.id];
    const res = pane.indResults?.[ind.uid] || {};
    const tip = (i) => (i.tooltip ? ` <span class="ist-i" title="${esc(i.tooltip)}">ⓘ</span>` : "");
    const ctl = (i) => {
      const v = ind.params?.[i.key] ?? i.default;
      if (i.type === "bool") return `<input data-k="${i.key}" data-type="bool" type="checkbox" ${v === true || v === "on" ? "checked" : ""}>`;
      if (i.type === "source") {
        // Indicators on indicators: any output of another indicator on this chart can be the source.
        const others = pane.cfg.indicators
          .filter((x) => x.uid !== ind.uid && !String(x.params?.source || "").includes(ind.uid) && BY_ID[x.id]?.outputs.length)
          .flatMap((x) => BY_ID[x.id].outputs.filter((o) => !o.signal).map((o) => [`ind:${x.uid}:${o.key}`, `${(/\(([^)]+)\)$/.exec(BY_ID[x.id].name)?.[1].split(" / ")[0] || BY_ID[x.id].name)} ${pane.indicatorParamsLabel(x)}: ${o.label}`]));
        const price = ["close", "open", "high", "low", "hl2", "hlc3", "ohlc4", "hlcc4"].map((s) => `<option ${s === v ? "selected" : ""}>${s}</option>`).join("");
        const inds = others.map(([val, label]) => `<option value="${esc(val)}" ${val === v ? "selected" : ""}>${esc(label)}</option>`).join("");
        return `<select data-k="${i.key}" class="ist-wide"><optgroup label="Price">${price}</optgroup>${inds ? `<optgroup label="Another indicator">${inds}</optgroup>` : ""}</select>`;
      }
      if (i.type === "color") return `<input data-k="${i.key}" class="ist-sw" type="color" title="${esc(i.label ?? i.key)}" value="${esc(/^#[0-9a-f]{6}$/i.test(v) ? v : i.default)}">`;
      if (i.type === "select") return `<select data-k="${i.key}">${i.options.map((s) => `<option ${s === v ? "selected" : ""}>${esc(s)}</option>`).join("")}</select>`;
      if (i.type === "time") {
        const local = v ? new Date((v - new Date(v * 1000).getTimezoneOffset() * 60) * 1000).toISOString().slice(0, 16) : "";
        return `<input data-k="${i.key}" data-type="time" type="datetime-local" value="${local}"><button class="btn small" type="button" data-pick="${i.key}">Pick on chart</button>`;
      }
      if (i.type === "text") return `<input data-k="${i.key}" class="ist-wide" type="text" maxlength="200" value="${esc(v)}">`;
      return `<input data-k="${i.key}" data-type="${i.type}" class="ist-num" type="number" step="${i.type === "int" ? 1 : "any"}" value="${v}">`;
    };
    // A checkbox carries its label to the right; a colour square keeps its label as a tooltip.
    const item = (i, inline) => {
      if (i.type === "bool") return `<label class="ist-chk">${ctl(i)}<span>${esc(i.label ?? i.key)}</span>${tip(i)}</label>`;
      if (i.type === "color" && inline) return ctl(i);
      return `<label class="ist-it"><span>${esc(i.label ?? i.key)}${tip(i)}</span>${ctl(i)}</label>`;
    };
    const rows = (list) => {
      let html = "";
      for (let k = 0; k < list.length; ) {
        const i = list[k];
        let m = k + 1;
        if (i.inline) while (m < list.length && list[m].inline === i.inline) m++;
        if (m - k > 1) html += `<div class="ist-inline">${list.slice(k, m).map((x) => item(x, true)).join("")}</div>`;
        else if (i.type === "bool") html += `<div class="ist-row">${item(i)}</div>`;
        else html += `<div class="ist-row"><span class="ist-l">${esc(i.label ?? i.key)}${tip(i)}</span><span class="ist-c">${ctl(i)}</span></div>`;
        k = m;
      }
      return html;
    };
    // Ungrouped inputs first without a header, then each group in order of first appearance.
    const groups = new Map([["", []]]);
    for (const i of def.inputs || []) {
      if (!groups.has(i.group || "")) groups.set(i.group, []);
      groups.get(i.group || "").push(i);
    }
    let inputsHtml = [...groups].filter(([, l]) => l.length).map(([g, l]) => `<div class="ist-sec">${g ? `<div class="ist-h">${esc(g)}</div>` : ""}${rows(l)}</div>`).join("");
    if (!inputsHtml) inputsHtml = '<div class="ist-sec"><span class="hint-text">No inputs.</span></div>';
    const tfOpts = ["", "5m", "15m", "1h", "4h", "1D", "1W", "1M"].map((t) => `<option value="${t}" ${(ind.tf || "") === t ? "selected" : ""}>${t || `Same as chart (${pane.cfg.tf})`}</option>`).join("");
    inputsHtml += `<div class="ist-sec"><div class="ist-h">Timeframe</div><div class="ist-row"><span class="ist-l">Timeframe</span><span class="ist-c"><select data-tf>${tfOpts}</select></span></div><p class="hint-text">A higher timeframe shows its value once each of its bars has closed, so history never peeks ahead.</p></div>`;

    // Style tab: what the user sees now is the script's own default overridden by their choice.
    const hex = (c) => (/^#[0-9a-f]{6}/i.test(c || "") ? c.slice(0, 7) : null);
    const styleRows = def.outputs
      .map((o) => {
        const st = ind.styles?.[o.key] || {};
        const dflt = { width: res.styles?.[o.key]?.width ?? o.lineWidth ?? 1, style: res.styles?.[o.key]?.style ?? "solid" };
        const first = res.lineColors?.[o.key]?.find((c) => hex(c));
        // a saved colour equal to the default is left over from the old settings box, not a choice
        const saved = hex(ind.colors?.[o.key]);
        const chosen = saved && saved.toLowerCase() !== String(o.color).toLowerCase() ? saved : null;
        const col = chosen || hex(first) || hex(o.color) || "#808080";
        const line = o.kind !== "histogram" && !o.signal;
        const w = st.width ?? dflt.width, ls = st.style ?? dflt.style;
        const selW = line ? `<select data-sw="${o.key}" title="Line width">${[1, 2, 3, 4].map((n) => `<option ${n === w ? "selected" : ""}>${n}</option>`).join("")}</select>` : "";
        const selS = line ? `<select data-ss="${o.key}" title="Line style">${["solid", "dashed", "dotted"].map((s) => `<option value="${s}" ${s === ls ? "selected" : ""}>${s[0].toUpperCase() + s.slice(1)}</option>`).join("")}</select>` : "";
        return `<div class="ist-row"><label class="ist-chk"><input type="checkbox" data-sv="${o.key}" ${st.hidden ? "" : "checked"}><span>${esc(res.titles?.[o.key] ?? o.label)}</span></label><span class="ist-c"><input class="ist-sw" type="color" data-c="${o.key}" data-init="${col}" value="${col}">${selW}${selS}</span></div>`;
      })
      .join("");

    // Level lines (RSI's 30 / 50 / 70 ...): each can be hidden, moved, recoloured and restyled.
    const mutedHex = (() => {
      const c = getComputedStyle(document.documentElement).getPropertyValue("--muted").trim();
      if (/^#[0-9a-f]{6}$/i.test(c)) return c.toLowerCase();
      if (/^#[0-9a-f]{3}$/i.test(c)) return "#" + [...c.slice(1)].map((x) => x + x).join("").toLowerCase();
      const m = /rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/.exec(c);
      return m ? "#" + [m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, "0")).join("") : "#787b86";
    })();
    const levels = levelList(def);
    // listed top to bottom like on the chart (Upper Band first); saved by position in the list
    const levelRows = [...levels]
      .sort((a, b) => b.value - a.value)
      .map((lv) => {
        const st = ind.levelStyles?.[lv.index] || {};
        const dflt = (hex(lv.color) || mutedHex).toLowerCase();
        const col = hex(st.color) || dflt;
        const ls = st.style || "dashed";
        const v = Number.isFinite(st.value) ? st.value : lv.value;
        return `<div class="ist-row"><label class="ist-chk"><input type="checkbox" data-lv="${lv.index}" ${st.hidden ? "" : "checked"}><span>${esc(lv.name)}</span></label><span class="ist-c"><input class="ist-num" type="number" step="any" data-lvv="${lv.index}" value="${v}" title="Value"><input class="ist-sw" type="color" data-lvc="${lv.index}" data-init="${col}" data-def="${dflt}" value="${col}"><select data-lvs="${lv.index}" title="Line style">${["solid", "dashed", "dotted"].map((s) => `<option value="${s}" ${s === ls ? "selected" : ""}>${s[0].toUpperCase() + s.slice(1)}</option>`).join("")}</select></span></div>`;
      })
      .join("");
    // Classic display options, the same for every indicator. Missing means the default.
    const dsp = ind.display || {};
    const scaleDefault = (pane.paneOfInd?.[ind.uid] ?? (def.overlay ? 0 : 1)) > 0 || !!def.axisLabels;
    const decimals = [["", "Default"], ...[0, 1, 2, 3, 4, 5, 6, 8].map((n) => [String(n), String(n)])];
    const displayRows =
      `<div class="ist-row"><span class="ist-l">Decimals</span><span class="ist-c"><select data-dsp="precision" title="Decimals shown in the legend and on the price scale">${decimals.map(([v, t]) => `<option value="${v}" ${v === (Number.isInteger(dsp.precision) ? String(dsp.precision) : "") ? "selected" : ""}>${t}</option>`).join("")}</select></span></div>` +
      [["scaleLabels", "Labels on price scale", dsp.scaleLabels ?? scaleDefault], ["legendValues", "Values in status line", dsp.legendValues !== false], ["legendInputs", "Inputs in status line", dsp.legendInputs !== false]]
        .map(([k, t, on]) => `<div class="ist-row"><label class="ist-chk"><input type="checkbox" data-dsp="${k}" ${on ? "checked" : ""}><span>${t}</span></label></div>`)
        .join("");
    const stylePanel = `<div class="ist-sec">${styleRows || '<span class="hint-text">No outputs.</span>'}</div>${levels.length ? `<div class="ist-sec"><div class="ist-h">Levels</div>${levelRows}</div>` : ""}<div class="ist-sec"><div class="ist-h">Display</div>${displayRows}</div>`;

    const units = [["s", "Seconds"], ["m", "Minutes"], ["h", "Hours"], ["D", "Days"], ["W", "Weeks"], ["M", "Months"]];
    const visHtml = `<div class="ist-sec"><div class="ist-h">Show on these timeframes</div>${units.map(([u, l]) => `<div class="ist-row"><label class="ist-chk"><input type="checkbox" data-vis="${u}" ${Array.isArray(ind.visibleOn) && !ind.visibleOn.includes(u) ? "" : "checked"}><span>${l}</span></label></div>`).join("")}</div>`;

    const card = this.modal(
      def.name,
      `<div class="ist-tabs">${["Inputs", "Style", "Visibility"].map((t, k) => `<button type="button" data-tab="${k}" class="${k ? "" : "on"}">${t}</button>`).join("")}</div><div class="ist-panel" data-panel="0">${inputsHtml}</div><div class="ist-panel hidden" data-panel="1">${stylePanel}</div><div class="ist-panel hidden" data-panel="2">${visHtml}</div>`,
      {
        foot: '<button class="btn" data-reset>Defaults</button><span style="flex:1"></span><button class="btn" data-cancel>Cancel</button><button class="btn primary" data-ok>Ok</button>',
      },
    );
    card.style.width = "min(440px, 96vw)";
    card.querySelector(".modal-body").style.maxHeight = "70vh";
    card.querySelectorAll("[data-tab]").forEach((b) => {
      b.onclick = () => {
        card.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("on", x === b));
        card.querySelectorAll("[data-panel]").forEach((p) => p.classList.toggle("hidden", p.dataset.panel !== b.dataset.tab));
      };
    });
    const finish = () => {
      this.closeModal();
      pane.render(false);
      this.persist();
    };
    card.querySelector("[data-ok]").onclick = () => {
      ind.params = {};
      card.querySelectorAll("[data-k]").forEach((el) => {
        const t = el.dataset.type;
        ind.params[el.dataset.k] =
          t === "bool"
            ? el.checked
            : t === "time"
              ? el.value ? Math.floor(new Date(el.value).getTime() / 1000) : 0
              : t ? Number(el.value) : el.value;
      });
      // Only colours the user changed (or had already) are stored, so a script's own per-level colours keep working.
      const colors = {};
      card.querySelectorAll("[data-c]").forEach((el) => {
        const k = el.dataset.c;
        const outDefault = String(def.outputs.find((o) => o.key === k)?.color || "").toLowerCase();
        if (el.value !== el.dataset.init) colors[k] = el.value;
        else if (ind.colors?.[k] && String(ind.colors[k]).toLowerCase() !== outDefault) colors[k] = ind.colors[k];
      });
      ind.colors = colors;
      const styles = {};
      for (const o of def.outputs) {
        const k = o.key, s = {};
        const dW = res.styles?.[k]?.width ?? o.lineWidth ?? 1, dS = res.styles?.[k]?.style ?? "solid";
        if (!card.querySelector(`[data-sv="${k}"]`).checked) s.hidden = true;
        const w = card.querySelector(`[data-sw="${k}"]`), ls = card.querySelector(`[data-ss="${k}"]`);
        if (w && Number(w.value) !== dW) s.width = Number(w.value);
        if (ls && ls.value !== dS) s.style = ls.value;
        if (Object.keys(s).length) styles[k] = s;
      }
      if (Object.keys(styles).length) ind.styles = styles;
      else delete ind.styles;
      // Level lines: only what differs from the default is stored, by level position.
      const levelStyles = {};
      for (const lv of levels) {
        const k = lv.index, s = {};
        const cEl = card.querySelector(`[data-lvc="${k}"]`), vEl = card.querySelector(`[data-lvv="${k}"]`);
        const was = ind.levelStyles?.[k] || {};
        if (!card.querySelector(`[data-lv="${k}"]`).checked) s.hidden = true;
        if (vEl.value !== "" && Number.isFinite(Number(vEl.value)) && Number(vEl.value) !== lv.value) s.value = Number(vEl.value);
        const col = cEl.value !== cEl.dataset.init ? cEl.value : was.color;
        if (col && col.toLowerCase() !== cEl.dataset.def) s.color = col;
        const ls = card.querySelector(`[data-lvs="${k}"]`).value;
        if (ls !== "dashed") s.style = ls;
        if (Object.keys(s).length) levelStyles[k] = s;
      }
      if (Object.keys(levelStyles).length) ind.levelStyles = levelStyles;
      else delete ind.levelStyles;
      const display = {};
      const decEl = card.querySelector('[data-dsp="precision"]');
      if (decEl.value !== "") display.precision = Number(decEl.value);
      if (card.querySelector('[data-dsp="scaleLabels"]').checked !== scaleDefault) display.scaleLabels = !scaleDefault;
      if (!card.querySelector('[data-dsp="legendValues"]').checked) display.legendValues = false;
      if (!card.querySelector('[data-dsp="legendInputs"]').checked) display.legendInputs = false;
      if (Object.keys(display).length) ind.display = display;
      else delete ind.display;
      const on = [...card.querySelectorAll("[data-vis]")].filter((el) => el.checked).map((el) => el.dataset.vis);
      if (on.length < units.length) ind.visibleOn = on;
      else delete ind.visibleOn;
      ind.tf = card.querySelector("[data-tf]").value || undefined;
      finish();
    };
    card.querySelector("[data-cancel]").onclick = () => this.closeModal();
    card.querySelectorAll("[data-pick]").forEach((b) => {
      b.onclick = () => {
        this.closeModal();
        this.pickAnchor(pane, ind.uid, b.dataset.pick);
      };
    });
    card.querySelector("[data-reset]").onclick = () => {
      ind.params = {};
      ind.colors = {};
      delete ind.styles;
      delete ind.levelStyles;
      delete ind.display;
      delete ind.visibleOn;
      if (def.timeframe) ind.tf = def.timeframe;
      finish();
    };
  }

  openSettings() {
    const s = this.settings;
    const look = { ...LOOK_DEFAULTS, ...s.look };
    const dark = s.theme !== "light";
    const themeCss = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim().toLowerCase();
    const card = this.modal(
      "Settings",
      `<div class="form-grid">
      <label class="field">Bars to load per chart<input id="sBars" type="number" min="200" max="${MAX_BARS}" step="100" value="${s.bars}"></label>
      <label class="field">Time axis<select id="sUtc"><option value="0" ${!s.utc ? "selected" : ""}>My local time</option><option value="1" ${s.utc ? "selected" : ""}>UTC</option></select></label>
      <label class="field">Volume on the price chart<select id="sVol"><option value="1" ${s.volume ? "selected" : ""}>Show</option><option value="0" ${!s.volume ? "selected" : ""}>Hide</option></select></label>
      <label class="field">When you switch Log on or off<select id="sMath"><option value="keep" ${s.drawMath !== "chart" ? "selected" : ""}>New lines keep their prices</option><option value="chart" ${s.drawMath === "chart" ? "selected" : ""}>New lines stay straight</option></select></label>
      <label class="field">After placing a drawing<select id="sStay"><option value="0" ${!s.stayInDrawMode ? "selected" : ""}>Back to cursor</option><option value="1" ${s.stayInDrawMode ? "selected" : ""}>Keep the tool</option></select></label>
      <label class="field">Latest candles<select id="sCentre"><option value="0" ${!s.centreLast ? "selected" : ""}>At the right edge</option><option value="35" ${s.centreLast ? "selected" : ""}>Last 35 in the centre</option></select></label>
      <label class="field">Crosshair across charts<select id="sSync"><option value="0" ${!s.syncCrosshair ? "selected" : ""}>Independent</option><option value="1" ${s.syncCrosshair ? "selected" : ""}>Synced</option></select></label>
      <label class="field">Buy/Sell box on chart<select id="sQuick"><option value="1" ${s.quickBox !== false ? "selected" : ""}>Show</option><option value="0" ${s.quickBox === false ? "selected" : ""}>Hide</option></select></label>
    </div><h4>Chart look</h4><div class="form-grid">
      <label class="field">Up candles<input id="lUp" type="color" value="${look.up || themeCss("--up")}"></label>
      <label class="field">Down candles<input id="lDown" type="color" value="${look.down || themeCss("--down")}"></label>
      <label class="field">Background<select id="lBgOn"><option value="0" ${!look.bg ? "selected" : ""}>Follow the theme</option><option value="1" ${look.bg ? "selected" : ""}>My colour</option></select></label>
      <label class="field">Background colour<input id="lBg" type="color" value="${look.bg || themeCss("--bg")}"></label>
      <label class="field">Grid lines<select id="lGrid">${[["both", "Both"], ["vert", "Vertical only"], ["horz", "Horizontal only"], ["none", "None"]].map(([v, t]) => `<option value="${v}" ${look.grid === v ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      <label class="field">Candle borders<select id="lBorders"><option value="0" ${!look.borders ? "selected" : ""}>Hide</option><option value="1" ${look.borders ? "selected" : ""}>Show</option></select></label>
      <label class="field">Wicks<select id="lWicks"><option value="1" ${look.wicks ? "selected" : ""}>Show</option><option value="0" ${!look.wicks ? "selected" : ""}>Hide</option></select></label>
      <label class="field">Last price line<select id="lLine"><option value="1" ${look.priceLine ? "selected" : ""}>Show</option><option value="0" ${!look.priceLine ? "selected" : ""}>Hide</option></select></label>
      <label class="field">Countdown to bar close<select id="lCount"><option value="1" ${look.countdown ? "selected" : ""}>Show</option><option value="0" ${!look.countdown ? "selected" : ""}>Hide</option></select></label>
      <label class="field">Line and area charts<input id="lLineCol" type="color" value="${look.line || "#2962ff"}"></label>
      <label class="field">Grid colour<select id="lGridOn"><option value="0" ${!look.gridColor ? "selected" : ""}>Follow the theme</option><option value="1" ${look.gridColor ? "selected" : ""}>My colour</option></select></label>
      <label class="field">Grid line colour<input id="lGridCol" type="color" value="${look.gridColor || (dark ? "#1d2224" : "#e0e3eb")}"></label>
      <label class="field">Text and scales<select id="lTextOn"><option value="0" ${!look.text ? "selected" : ""}>Follow the theme</option><option value="1" ${look.text ? "selected" : ""}>My colour</option></select></label>
      <label class="field">Text colour<input id="lTextCol" type="color" value="${look.text || (dark ? "#e6e8e8" : "#131722")}"></label>
    </div><p class="hint-text">Picking a colour switches its "Follow the theme" to "My colour". Everything you save lives in the <code>data</code> folder next to the app, on your machine.</p>`,
      { foot: '<button class="btn" data-reset>Default look</button><button class="btn primary" data-ok>Save</button>' },
    );
    // Choosing a colour means you want it, so its "Follow the theme" switch flips to "My colour".
    for (const [pick, sw] of [["#lBg", "#lBgOn"], ["#lGridCol", "#lGridOn"], ["#lTextCol", "#lTextOn"]])
      card.querySelector(pick).oninput = () => (card.querySelector(sw).value = "1");
    card.querySelector("[data-reset]").onclick = () => {
      delete s.look;
      this.closeModal();
      this.persist();
      this.panes.forEach((p) => { p.applyTheme(); p.load({ keepView: true }); });
    };
    card.querySelector("[data-ok]").onclick = () => {
      const lookChanged = (v, def) => (v.toLowerCase() === def ? "" : v);
      s.look = {
        up: lookChanged($("#lUp").value, themeCss("--up")),
        down: lookChanged($("#lDown").value, themeCss("--down")),
        bg: $("#lBgOn").value === "1" ? $("#lBg").value : "",
        grid: $("#lGrid").value,
        borders: $("#lBorders").value === "1",
        wicks: $("#lWicks").value === "1",
        priceLine: $("#lLine").value === "1",
        line: lookChanged($("#lLineCol").value, "#2962ff"),
        gridColor: $("#lGridOn").value === "1" ? $("#lGridCol").value : "",
        text: $("#lTextOn").value === "1" ? $("#lTextCol").value : "",
        countdown: $("#lCount").value === "1",
      };
      const centreChanged = (Number($("#sCentre").value) || 0) !== (s.centreLast || 0);
      Object.assign(s, {
        bars: Math.max(200, Math.min(MAX_BARS, Number($("#sBars").value) || 3000)),
        utc: $("#sUtc").value === "1",
        volume: $("#sVol").value === "1",
        drawMath: $("#sMath").value,
        stayInDrawMode: $("#sStay").value === "1",
        syncCrosshair: $("#sSync").value === "1",
        quickBox: $("#sQuick").value === "1",
        centreLast: Number($("#sCentre").value) || 0,
      });
      this.quickbox?.sync();
      this.closeModal();
      this.persist();
      this.panes.forEach((p) => { p.applyTheme(); p.load({ keepView: !centreChanged }); });
    };
  }

  syncCrosshair(src, p) {
    const utc = src.timeOfLogical(p.logical);
    for (const pane of this.panes) {
      if (pane === src || !pane.shown.length) continue;
      const l = pane.logicalOf(utc);
      const i = Math.max(0, Math.min(pane.shown.length - 1, Math.round(l)));
      const b = pane.shown[i];
      if (b) pane.chart.setCrosshairPosition(b.close, pane.times[i], pane.main);
    }
  }

  exportCsv() {
    const p = this.active;
    const extra = {};
    for (const ind of p.cfg.indicators) {
      const def = BY_ID[ind.id];
      const res = p.indResults[ind.uid] || {};
      for (const o of def?.outputs || [])
        if (Array.isArray(res[o.key])) extra[`${ind.id}_${o.key}`] = res[o.key];
    }
    const f = {
      time: "unix+iso",
      pattern: "YYYY-MM-DD HH:mm:ss",
      utc: true,
      delimiter: ",",
      decimals: null,
      decimalComma: false,
      header: true,
      off: [],
      ...this.settings.csv,
    };
    const cols = ["open", "high", "low", "close", "volume", ...Object.keys(extra)];
    const opt = (v, label, cur) =>
      `<option value="${esc(v)}" ${String(cur) === v ? "selected" : ""}>${esc(label)}</option>`;
    const card = this.modal(
      "Export chart data (CSV)",
      `<div class="form-grid">
      <label class="field">Time<select id="cTime">${opt("unix+iso", "Unix seconds and ISO", f.time)}${opt("unix", "Unix seconds", f.time)}${opt("unixms", "Unix milliseconds", f.time)}${opt("iso", "ISO (2026-11-24T14:30:00Z)", f.time)}${opt("custom", "My own pattern", f.time)}</select></label>
      <label class="field">Pattern<input id="cPat" value="${esc(f.pattern)}" placeholder="DD/MM/YYYY HH:mm"></label>
      <label class="field">Pattern time zone<select id="cUtc">${opt("1", "UTC", f.utc ? "1" : "0")}${opt("0", "My local time", f.utc ? "1" : "0")}</select></label>
      <label class="field">Separator<select id="cDelim">${opt(",", "Comma ,", f.delimiter)}${opt(";", "Semicolon ;", f.delimiter)}${opt("\t", "Tab", f.delimiter)}${opt("|", "Pipe |", f.delimiter)}</select></label>
      <label class="field">Decimals<input id="cDec" type="number" min="0" max="12" value="${f.decimals ?? ""}" placeholder="As is"></label>
      <label class="field">Decimal mark<select id="cComma">${opt("0", "Point 1234.5", f.decimalComma ? "1" : "0")}${opt("1", "Comma 1234,5", f.decimalComma ? "1" : "0")}</select></label>
      <label class="field">Header row<select id="cHead">${opt("1", "Yes", f.header ? "1" : "0")}${opt("0", "No", f.header ? "1" : "0")}</select></label>
    </div><h4>Columns</h4><div class="row-flex" style="flex-wrap:wrap;gap:6px 16px">${cols.map((k) => `<label class="hint-text"><input type="checkbox" data-col="${esc(k)}" ${f.off.includes(k) ? "" : "checked"}> ${esc(k)}</label>`).join("")}</div>
    <p class="hint-text">Pattern tokens: YYYY YY MM DD HH mm ss. Put the separator inside the pattern (YYYY.MM.DD,HH:mm) to get separate date and time columns, the way MetaTrader writes them. Your choices are remembered.</p>`,
      { foot: '<button class="btn" data-reset>Defaults</button><button class="btn primary" data-ok>Download</button>' },
    );
    card.querySelector("[data-reset]").onclick = () => {
      delete this.settings.csv;
      this.persist();
      this.closeModal();
      this.exportCsv();
    };
    card.querySelector("[data-ok]").onclick = () => {
      const dec = $("#cDec").value;
      const off = [...card.querySelectorAll("[data-col]")].filter((el) => !el.checked).map((el) => el.dataset.col);
      this.settings.csv = {
        time: $("#cTime").value,
        pattern: $("#cPat").value || "YYYY-MM-DD HH:mm:ss",
        utc: $("#cUtc").value === "1",
        delimiter: $("#cDelim").value,
        decimals: dec === "" ? null : Math.max(0, Math.min(12, Number(dec))),
        decimalComma: $("#cComma").value === "1",
        header: $("#cHead").value === "1",
        off,
      };
      this.persist();
      const ext = this.settings.csv.delimiter === "\t" ? "tsv" : "csv";
      download(
        `${ticker(p.cfg.symbol)}-${p.cfg.tf}.${ext}`,
        toCsv(p.shown, extra, { ...this.settings.csv, columns: cols.filter((k) => !off.includes(k)) }),
      );
      this.closeModal();
    };
  }

  // ---------- keys ----------
  bindKeys() {
    document.addEventListener("keydown", (e) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test(
        document.activeElement?.tagName,
      );
      if (e.key === "Escape") {
        if (!$("#modal").classList.contains("hidden")) return this.closeModal();
        if (this.tool !== "cursor") return this.setTool("cursor");
        if (this.active?.drawings.selected) {
          this.active.drawings.selected = null;
          this.active.drawings.update();
        }
        return;
      }
      if (!typing && (e.ctrlKey || e.metaKey) && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === "z" || k === "y") {
          e.preventDefault();
          return this.undoDrawing(k === "y" || e.shiftKey);
        }
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        this.active?.deleteSelectedDrawing()
      ) {
        e.preventDefault();
        return;
      }
      if (!$("#modal").classList.contains("hidden")) return;
      if (/^[a-z0-9^]$/i.test(e.key)) {
        e.preventDefault();
        this.openSymbolSearch(e.key.toUpperCase());
      }
    });
  }

  // A drawn line as an alert condition: trend lines and rays are checked at the line's price on
  // each bar, on the server, so they fire with this tab closed.
  lineOperandFor(d) {
    const [a, b] = d.points;
    // the maths the line is showing right now, so the alert matches what's on screen
    const math = mathFor(d, this.active.chartMath);
    const line = (usual, label, extend = d.extend || usual) => ({ kind: "line", label, line: { t1: a.time, p1: a.price, t2: b.time, p2: b.price, extend, math } });
    switch (d.type) {
      case "hline": return { kind: "value", v: Number(a.price.toPrecision(8)) };
      case "hray": return { kind: "line", label: "Horizontal ray", line: { t1: a.time, p1: a.price, t2: a.time + 1, p2: a.price, extend: "right", math } };
      case "trend": return line("none", "Trend line (between its two points)");
      case "ray": return line("right", "Ray");
      case "extended": return line("both", "Extended line");
      case "channel": return line("none", "Channel's first line");
      default: return null;
    }
  }

  alertOnSelectedDrawing() {
    const d = this.active?.drawings.selected;
    if (!d) return this.toast("Click a line on the chart first to select it.");
    const right = this.lineOperandFor(d);
    if (!right) return this.toast("Alerts work on trend lines, rays, extended and horizontal lines.");
    this.panels.openAlertDialog({ rules: [{ left: { kind: "price", field: "close" }, op: "crosses", right }] });
  }

  // ---------- replay across charts ----------
  syncReplayFrom(pane, bar) {
    if (!bar) return;
    const end = bar.time + parseTf(pane.cfg.tf).seconds;
    for (const p of this.panes) if (p !== pane && p.bars.length && !(p.replay && !p.replay.follower)) p.replayTo(end);
  }
  onReplayStart(pane) {
    if (this.settings.syncReplay && !pane.replay?.follower) this.syncReplayFrom(pane, pane.bars[pane.replay.index]);
    this.syncToolbar();
    this.quickbox?.sync();
    this.panels?.onReplayChange?.();
  }
  onReplayBar(pane, bar) {
    if (this.settings.syncReplay && !pane.replay?.follower) this.syncReplayFrom(pane, bar);
    this.panels?.onReplayBar?.(pane, bar);
  }
  onReplayStop(pane) {
    for (const p of this.panes) if (p !== pane && p.replay?.follower) p.stopReplay();
    this.syncToolbar();
    this.quickbox?.sync();
    this.panels?.onReplayChange?.();
  }

  // ---------- prices, alerts, status ----------
  onPrice(symbol, price) {
    this.prices[symbol] = price;
    for (const fn of this.priceListeners) fn(symbol, price);
  }

  listenAlerts() {
    onAlert((e) => {
      this.toast(`Alert: ${e.text}`, "alert", 12000);
      this.beep();
      if ("Notification" in window && Notification.permission === "granted")
        try { new Notification("Syafiq alert", { body: e.text }); } catch { /* Android browsers refuse; the toast and beep still show */ }
      this.panels?.onAlertFired?.(e);
    });
  }

  beep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator(),
        g = ctx.createGain();
      o.connect(g);
      g.connect(ctx.destination);
      o.frequency.value = 880;
      g.gain.value = 0.08;
      o.start();
      o.stop(ctx.currentTime + 0.25);
    } catch {
      /* no audio */
    }
  }

  // Online only: a sign-out button, and no buttons for things this person can't do.
  async showAccount() {
    const me = await api.get("/api/me").catch(() => null);
    if (!me?.online) return;
    document.body.classList.add("online");
    document.body.classList.toggle("guest", !me.owner);
    const out = document.createElement("button");
    out.className = "rail-btn";
    out.title = `Sign out (${me.email})`;
    out.setAttribute("aria-label", "Sign out");
    out.innerHTML = '<svg viewBox="0 0 24 24"><path d="M10 5H5v14h5M14 8l4 4-4 4M9 12h9" /></svg>';
    out.onclick = async () => {
      await api.post("/api/auth/logout").catch(() => {});
      location.replace("/login");
    };
    document.querySelector(".rail-bottom")?.prepend(out);
  }

  async checkHealth() {
    try {
      const h = await api.get("/api/health");
      const failing = Object.entries(h.providers || {})
        .filter(([, v]) => !v.ok)
        .map(([k]) => k);
      this.setStatus(
        failing.length ? "warn" : "ok",
        failing.length
          ? `Some sources are failing (${failing.join(", ")}); fallbacks are in use.`
          : "All data sources responding",
      );
    } catch {
      this.setStatus(
        "bad",
        "The local server is not responding. Is it still running?",
      );
    }
  }
  setStatus(level, title) {
    const el = $("#status");
    el.className = `status ${level}`;
    if (title) el.title = title;
  }

  toast(text, kind = "", ms = 3500) {
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.textContent = text;
    $("#toasts").appendChild(el);
    setTimeout(() => el.remove(), ms);
  }
}

const app = new App();
window.app = app;
app.init().catch((e) => {
  console.error(e);
  document.body.insertAdjacentHTML(
    "beforeend",
    `<div class="toast err" style="position:fixed;left:20px;bottom:20px">Startup failed: ${esc(e.message)}</div>`,
  );
});
