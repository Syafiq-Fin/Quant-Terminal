// TradingView-style menus for a selected drawing: the floating toolbar, its colour and line
// pickers, and the settings screen (Style, Text, Coordinates, Visibility).
import { TOOL_BY_ID } from "./drawings.js";
import { STYLE_KEYS, VIS_UNITS, can, styleOf, withAlpha, levelsOf } from "../lib/draw-style.js";
import { ratioName } from "./gann.js";
import { toV, fromV, mathFor } from "../lib/draw-math.js";

const svg = (p) => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const ICON = {
  grip: svg('<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" stroke-width="3"/>'),
  template: svg('<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM17 14v6M14 17h6"/>'),
  line: svg('<path d="M4 20l1-4L16 5l3 3L8 19z"/>'),
  fill: svg('<path d="M5 11l7-7 7 7-7 7zM5 11h14M20 16c1.500 2 1.500 3.500 0 3.500s-1.500-1.500 0-3.500z"/>'),
  text: svg('<path d="M5 7V5h14v2M12 5v14M9 19h6"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M5.600 18.400l2.100-2.100M16.300 7.700l2.100-2.100"/>'),
  trash: svg('<path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/>'),
  more: svg('<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.500"/>'),
};
const SWATCHES = [
  "#ffffff", "#d1d4dc", "#9598a1", "#787b86", "#5d606b", "#2a2e39", "#000000",
  "#f23645", "#ff9800", "#ffeb3b", "#4caf50", "#089981", "#00bcd4", "#2962ff",
  "#673ab7", "#9c27b0", "#e91e63", "#880e4f", "#e65100", "#1b5e20", "#0d47a1",
];
const DASHES = [["solid", "Solid"], ["dashed", "Dashed"], ["dotted", "Dotted"]];
const EXTENDS = [["none", "Don't extend"], ["right", "Extend right"], ["left", "Extend left"], ["both", "Extend both"]];
const opt = (list, value) => list.map(([v, l]) => `<option value="${v}"${String(v) === String(value) ? " selected" : ""}>${l}</option>`).join("");
const escapeHtml = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const nameOf = (d) => d.name || TOOL_BY_ID[d.type]?.label || "Drawing";

// ---------- popover (colours, widths, line styles, menus) ----------
let pop = null;
export function closePop() {
  pop?.remove();
  pop = null;
  document.removeEventListener("pointerdown", outside, true);
}
const outside = (e) => {
  if (pop && !pop.contains(e.target) && !e.target.closest("[data-pop]")) closePop();
};
function openPop(anchor, html) {
  closePop();
  pop = document.createElement("div");
  pop.className = "draw-pop";
  pop.innerHTML = html;
  document.body.append(pop);
  const a = anchor.getBoundingClientRect(),
    p = pop.getBoundingClientRect();
  pop.style.left = `${Math.max(6, Math.min(a.left, innerWidth - p.width - 6))}px`;
  pop.style.top = `${a.bottom + p.height + 8 > innerHeight ? Math.max(6, a.top - p.height - 6) : a.bottom + 6}px`;
  document.addEventListener("pointerdown", outside, true);
  return pop;
}

function colorPop(anchor, value, onPick) {
  let hex = value.slice(0, 7),
    alpha = value.length === 9 ? parseInt(value.slice(7), 16) / 255 : 1;
  const el = openPop(
    anchor,
    `<div class="draw-swatches">${SWATCHES.map((c) => `<button type="button" data-c="${c}" style="background:${c}" title="${c}"></button>`).join("")}</div>
    <label class="draw-row">Custom <input type="color" value="${hex}"></label>
    <label class="draw-row">Opacity <input type="range" min="0" max="100" value="${Math.round(alpha * 100)}"><output>${Math.round(alpha * 100)}%</output></label>`,
  );
  const send = () => onPick(alpha >= 1 ? hex : withAlpha(hex, alpha));
  el.onclick = (e) => {
    const c = e.target.dataset.c;
    if (!c) return;
    hex = c;
    el.querySelector('[type="color"]').value = c;
    send();
  };
  el.oninput = (e) => {
    if (e.target.type === "color") hex = e.target.value;
    else {
      alpha = e.target.value / 100;
      el.querySelector("output").textContent = `${e.target.value}%`;
    }
  };
  el.onchange = send;
}

export function listPop(anchor, items, onPick) {
  const el = openPop(anchor, items.map(([v, label, on]) => `<button type="button" class="draw-item${on ? " on" : ""}" data-v="${v}">${label}</button>`).join(""));
  el.onclick = (e) => {
    const b = e.target.closest("[data-v]");
    if (!b) return;
    closePop();
    onPick(b.dataset.v);
  };
}

// ---------- per-tool defaults ----------
export const defaultsFor = (app, type) => structuredClone(app.settings.drawDefaults?.[type] || {});
function saveDefault(app, d) {
  const keep = Object.fromEntries(STYLE_KEYS.filter((k) => d[k] !== undefined).map((k) => [k, d[k]]));
  app.settings.drawDefaults = { ...app.settings.drawDefaults, [d.type]: structuredClone(keep) };
  app.persist();
  app.toast(`New ${TOOL_BY_ID[d.type].label.toLowerCase()} drawings will look like this.`);
}
function reset(app, d) {
  delete app.settings.drawDefaults?.[d.type];
  app.persist();
  for (const k of STYLE_KEYS) if (k !== "math" && k !== "vis") delete d[k];
}
const templateItems = [["save", "Save as default"], ["reset", "Reset to standard look"]];

// ---------- floating toolbar ----------
export function buildToolbar(pane, el) {
  const bar = document.createElement("div");
  bar.className = "draw-bar hidden";
  pane.selBar = bar;
  el.append(bar);
  const change = (fn) => {
    const d = pane.drawings.selected;
    if (!d || d.locked) return;
    fn(d);
    pane.drawings.update();
    pane.saveDrawings();
  };

  bar.onclick = (e) => {
    const b = e.target.closest("[data-act]");
    const d = pane.drawings.selected;
    if (!b || !d || b.disabled) return;
    const s = styleOf(d);
    const colour = (key, value) => colorPop(b, value, (c) => change((x) => (x[key] = c)));
    switch (b.dataset.act) {
      case "line": return colour("color", s.color);
      case "fill": return colorPop(b, s.fillColor, (c) => change((x) => ((x.fillColor = c), (x.fill = true))));
      case "text": return colour("textColor", s.textColor);
      case "width": return listPop(b, [1, 2, 3, 4].map((w) => [w, `<i style="height:${w}px"></i>${w}px`, w === s.width]), (w) => change((x) => (x.width = +w)));
      case "dash": return listPop(b, DASHES.map(([v, l]) => [v, `<i class="${v}"></i>${l}`, v === s.dash]), (v) => change((x) => (x.dash = v)));
      case "template": return listPop(b, templateItems, (v) => (v === "save" ? saveDefault(pane.app, d) : change((x) => reset(pane.app, x))));
      case "settings": return openSettings(pane);
      case "delete": return pane.deleteSelectedDrawing();
      case "more":
        return listPop(b, [["settings", "Settings…"], ["lock", d.locked ? "Unlock" : "Lock"], ["copy", "Duplicate"], ["front", "Bring to front"]], (v) => {
          if (v === "settings") openSettings(pane);
          else if (v === "lock") pane.toggleLock();
          else if (v === "copy") pane.duplicateDrawing();
          else pane.bringToFront();
        });
    }
  };

  // drag the bar out of the way by its grip
  bar.addEventListener("pointerdown", (e) => {
    const grip = e.target.closest(".grip");
    if (!grip) return;
    e.preventDefault();
    closePop();
    grip.setPointerCapture(e.pointerId);
    const from = { x: e.clientX - bar.offsetLeft, y: e.clientY - bar.offsetTop };
    grip.onpointermove = (ev) => {
      pane.barAt = { x: ev.clientX - from.x, y: ev.clientY - from.y };
      place(pane);
    };
    grip.onpointerup = grip.onpointercancel = () => (grip.onpointermove = null);
  });
}

function place(pane) {
  const bar = pane.selBar,
    host = bar.parentElement;
  const maxX = Math.max(0, host.clientWidth - bar.offsetWidth),
    maxY = Math.max(0, host.clientHeight - bar.offsetHeight);
  const at = pane.barAt || { x: maxX / 2, y: 44 };
  bar.style.left = `${Math.max(0, Math.min(at.x, maxX))}px`;
  bar.style.top = `${Math.max(0, Math.min(at.y, maxY))}px`;
}

export function syncToolbar(pane) {
  const bar = pane.selBar;
  if (!bar) return;
  const d = pane.drawings.selected;
  const show = !!d && pane.app.tool === "cursor" && pane.drawReady;
  if (!show) {
    if (!bar.classList.contains("hidden")) closePop();
    bar.classList.add("hidden");
    return;
  }
  const has = can(d.type),
    s = styleOf(d);
  // rebuilt only when something it shows has changed, as this runs on every redraw
  const sig = JSON.stringify([d.id, d.type, d.locked, s.color, s.fillColor, s.textColor, s.width, s.dash]);
  bar.classList.remove("hidden");
  if (sig !== pane.barSig) {
    pane.barSig = sig;
    const off = d.locked ? " disabled" : "";
    const btn = (act, label, body, more = "") => `<button type="button" data-act="${act}" data-pop title="${label}" aria-label="${label}"${more}>${body}</button>`;
    const ink = (c) => `<b style="background:${c}"></b>`;
    bar.innerHTML =
      `<span class="grip" title="Move">${ICON.grip}</span>` +
      btn("template", "Template", ICON.template, off) +
      (has.line ? btn("line", d.type === "text" ? "Background colour" : "Line colour", ICON.line + ink(s.color), off) : "") +
      (has.fill ? btn("fill", "Fill colour", ICON.fill + ink(s.fillColor), off) : "") +
      btn("text", "Text colour", ICON.text + ink(s.textColor), off) +
      (has.stroke ? btn("width", "Thickness", `<em>${s.width}px</em>`, off) + btn("dash", "Line style", `<i class="${s.dash}"></i>`, off) : "") +
      btn("settings", "Settings", ICON.gear) +
      btn("delete", "Delete", ICON.trash, off) +
      btn("more", d.locked ? "Locked: more" : "More", d.locked ? "🔒" : ICON.more);
  }
  place(pane);
}

// ---------- settings screen ----------
export function openSettings(pane) {
  const app = pane.app,
    first = pane.drawings.selected;
  if (!first) return;
  closePop();
  const id = first.id,
    original = structuredClone(first);
  let d = structuredClone(first);
  let tab = "style";

  // show the edit on the chart straight away; Cancel puts the original back
  const show = (item) => {
    const i = pane.drawings.items.findIndex((x) => x.id === id);
    if (i < 0) return;
    pane.drawings.items[i] = item;
    pane.drawings.selected = item;
    pane.drawings.update();
  };

  const card = app.modal(nameOf(d), "", {
    foot: `<button type="button" class="btn more" data-pop title="Template">•••</button><button type="button" class="btn cancel">Cancel</button><button type="button" class="btn ok">Ok</button>`,
  });
  card.classList.add("draw-settings");
  const head = card.querySelector(".modal-head span"),
    body = card.querySelector(".modal-body");
  const rename = document.createElement("button");
  rename.type = "button";
  rename.className = "rename";
  rename.title = "Rename";
  rename.innerHTML = ICON.line;
  head.after(rename);
  rename.onclick = () => {
    const name = prompt("Name this drawing:", nameOf(d));
    if (name == null) return;
    d.name = name.trim() || undefined;
    head.textContent = nameOf(d);
    show(d);
  };

  let saved = false;
  app.onModalClose = () => {
    closePop();
    card.classList.remove("draw-settings");
    if (!saved) show(original);
  };
  card.querySelector(".cancel").onclick = () => app.closeModal();
  card.querySelector(".ok").onclick = () => {
    saved = true;
    show(d);
    app.closeModal();
    pane.saveDrawings();
  };
  card.querySelector(".more").onclick = (e) =>
    listPop(e.currentTarget, templateItems, (v) => {
      if (v === "save") return saveDefault(app, d);
      reset(app, d);
      show(d);
      render();
    });

  const colourButton = (key, value, label) => `<button type="button" class="draw-color" data-color="${key}" data-pop aria-label="${label}"><b style="background:${value}"></b></button>`;
  const lineControls = (colorKey, color, dashKey, dash, width) =>
    colourButton(colorKey, color, "Colour") +
    `<select data-k="${dashKey}">${opt(DASHES, dash)}</select>` +
    (width ? `<select data-k="width">${opt([[1, "1px"], [1.5, "1.5px"], [2, "2px"], [3, "3px"], [4, "4px"]], width)}</select>` : "");
  const row = (label, controls) => `<div class="draw-field"><span>${label}</span><div>${controls}</div></div>`;
  const check = (key, on, label) => `<label class="draw-check"><input type="checkbox" data-k="${key}"${on ? " checked" : ""}> ${label}</label>`;

  const barOf = (time) => Math.round((pane.logicalOf(time) - (pane.times.length - 1)) * 100) / 100;
  const dateOf = (time) => new Date((time + pane.shift) * 1000).toLocaleString("en-GB", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

  // the 1x1 line as numbers: how many candles it spans, and the price gained on each
  const candles = () => pane.logicalOf(d.points[1].time) - pane.logicalOf(d.points[0].time);
  const isLog = () => mathFor(d, pane.chartMath) === "log";
  const perCandle = () => {
    const math = mathFor(d, pane.chartMath),
      per = (toV(d.points[1].price, math) - toV(d.points[0].price, math)) / (candles() || 1);
    return +(isLog() ? (Math.exp(per) - 1) * 100 : per).toPrecision(6);
  };
  const slope = () =>
    row("Candles", `<input type="number" step="1" data-slope="candles" value="${+candles().toFixed(2)}">`) +
    row(isLog() ? "% per candle" : "Price per candle", `<input type="number" step="any" inputmode="decimal" data-slope="per" value="${perCandle()}">`) +
    `<p class="draw-date">1/1 line, on ${pane.cfg.tf} candles</p>`;

  const levelTitle = { fib: "Levels", gannfan: "Ratios (price / time)", gannbox: "Levels", gannsquare: "Grid", timelines: "Candles from the start" };
  const levels = () =>
    `<div class="draw-levels"><h4>${levelTitle[d.type]}</h4>` +
    levelsOf(d)
      .map(
        (l, i) =>
          `<div class="draw-level"><input type="checkbox" data-level="${i}" data-part="on"${l.on === false ? "" : " checked"} aria-label="Show"><input type="number" step="any" data-level="${i}" data-part="v" value="${+l.v.toFixed(4)}" title="${d.type === "gannfan" ? ratioName(l.v) : ""}">${colourButton(`level:${i}`, l.c || styleOf(d).color, "Level colour")}</div>`,
      )
      .join("") +
    `</div><button type="button" class="btn" data-add-level>Add level</button>`;
  const editLevel = (i, change) => (d.levels = levelsOf(d).map((l, j) => (j === i ? { ...l, ...change } : { ...l })));

  const pages = {
    style() {
      const s = styleOf(d),
        has = can(d.type);
      let h = "";
      if (has.extend) h += row("Extend", `<select data-k="extend">${opt(EXTENDS, s.extend)}</select>`);
      if (has.stroke) h += row(d.type === "rect" ? "Border" : "Line", lineControls("color", s.color, "dash", s.dash, s.width));
      else if (d.type === "text") h += row("Background", colourButton("color", s.color, "Background colour"));
      if (has.fill) {
        if (has.mid) h += row(check("mid", s.mid, "Middle line"), lineControls("midColor", s.midColor, "midDash", s.midDash));
        h += row(check("fill", s.fill, "Background"), colourButton("fillColor", s.fillColor, "Fill colour"));
      }
      if (d.type === "long" || d.type === "short") h += row("Reward : risk", `<input type="number" min="0.1" step="0.1" data-k="rr" value="${d.rr || 2}">`);
      if (d.type === "gannfan" || d.type === "gannsquare") h += slope();
      if (d.type === "gannbox" || d.type === "gannsquare") {
        h += row("Show", check("diag", s.diag, "Diagonals") + check("corners", s.corners, "Corner angles") + (d.type === "gannsquare" ? check("arcs", s.arcs, "Arcs") : ""));
      }
      if (has.levels && d.type !== "fib") h += row("Labels", check("labels", s.labels, "Show"));
      if (has.math) h += row("Maths", `<select data-k="math">${opt([["chart", "Follow the chart"], ["arith", "Arithmetic"], ["log", "Log"]], d.math || "chart")}</select>`);
      if (has.levels) h += levels();
      return h || `<p class="muted">Nothing to set here. See the other tabs.</p>`;
    },
    text() {
      const s = styleOf(d);
      const toggle = (k, label, style) => `<button type="button" class="draw-toggle${s[k] ? " on" : ""}" data-toggle="${k}" aria-pressed="${s[k]}" style="${style}">${label}</button>`;
      return (
        `<div class="draw-textbar">${colourButton("textColor", s.textColor, "Text colour")}<select data-k="textSize">${opt([10, 11, 12, 13, 14, 16, 20, 24, 28, 32].map((n) => [n, n]), s.textSize)}</select>${toggle("bold", "B", "font-weight:700")}${toggle("italic", "I", "font-style:italic")}</div>` +
        `<textarea data-k="text" placeholder="Add text">${escapeHtml(d.text)}</textarea>` +
        (d.type === "text" ? "" : row("Text alignment", `<select data-k="alignV">${opt([["top", "Top"], ["middle", "Inside"], ["bottom", "Bottom"]], s.alignV)}</select><select data-k="alignH">${opt([["left", "Left"], ["center", "Center"], ["right", "Right"]], s.alignH)}</select>`))
      );
    },
    coords() {
      return (
        d.points
          .map((p, i) =>
            row(
              `#${i + 1} (${d.type === "vline" ? "bar" : d.type === "hline" ? "price" : "price, bar"})`,
              (d.type === "vline" ? "" : `<input type="number" step="any" inputmode="decimal" data-point="${i}" data-axis="price" value="${+p.price.toPrecision(8)}">`) +
                (d.type === "hline" ? "" : `<input type="number" step="1" data-point="${i}" data-axis="bar" value="${barOf(p.time)}">`),
            ) + (d.type === "hline" ? "" : `<p class="draw-date" data-date="${i}">${dateOf(p.time)}</p>`),
          )
          .join("") + `<p class="muted">Bar 0 is the latest candle; minus numbers are in the past.</p>`
      );
    },
    vis() {
      return (
        VIS_UNITS.map(([u, label, max]) => {
          const r = d.vis?.[u] || {};
          return `<div class="draw-field vis"><label class="draw-check"><input type="checkbox" data-vis="${u}" data-part="on"${r.on === false ? "" : " checked"}> ${label}</label><div><input type="number" min="1" max="${max}" data-vis="${u}" data-part="from" value="${r.from ?? 1}"><span>–</span><input type="number" min="1" max="${max}" data-vis="${u}" data-part="to" value="${r.to ?? max}"></div></div>`;
        }).join("")
      );
    },
  };
  function render() {
    body.innerHTML =
      `<div class="draw-tabs" role="tablist">${[["style", "Style"], ["text", "Text"], ["coords", "Coordinates"], ["vis", "Visibility"]].map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === tab}">${l}</button>`).join("")}</div>` +
      `<div class="draw-page">${pages[tab]()}</div>`;
    if (d.locked) body.querySelectorAll(".draw-page input, .draw-page select, .draw-page textarea, .draw-page button").forEach((x) => (x.disabled = true));
  }

  body.onclick = (e) => {
    const t = e.target.closest("[data-tab]");
    if (t) {
      tab = t.dataset.tab;
      closePop();
      return render();
    }
    const c = e.target.closest("[data-color]");
    if (c) {
      const key = c.dataset.color;
      const n = key.startsWith("level:") ? +key.slice(6) : null;
      return colorPop(c, n == null ? styleOf(d)[key] : levelsOf(d)[n].c || styleOf(d).color, (v) => {
        if (n == null) d[key] = v;
        else editLevel(n, { c: v });
        c.firstElementChild.style.background = v;
        show(d);
      });
    }
    if (e.target.closest("[data-add-level]")) {
      d.levels = [...levelsOf(d).map((l) => ({ ...l })), { v: d.type === "timelines" ? 720 : 1, on: true }];
      show(d);
      return render();
    }
    const g = e.target.closest("[data-toggle]");
    if (g) {
      d[g.dataset.toggle] = !styleOf(d)[g.dataset.toggle];
      g.classList.toggle("on", d[g.dataset.toggle]);
      g.setAttribute("aria-pressed", d[g.dataset.toggle]);
      show(d);
    }
  };
  body.oninput = body.onchange = (e) => {
    const x = e.target;
    if (x.dataset.k) {
      const k = x.dataset.k;
      if (x.type === "checkbox") d[k] = x.checked;
      else if (["width", "textSize", "rr"].includes(k)) {
        if (!(+x.value > 0)) return;
        d[k] = +x.value;
      } else d[k] = x.value;
    } else if (x.dataset.point) {
      // only a box that was typed in moves its point, so the others keep their exact place
      if (x.value === "" || !Number.isFinite(+x.value)) return;
      const p = { ...d.points[+x.dataset.point] };
      if (x.dataset.axis === "price") {
        if (pane.chartMath === "log" && +x.value <= 0) return;
        p.price = +x.value;
      } else {
        const time = pane.timeOfLogical(pane.times.length - 1 + +x.value);
        if (time == null) return;
        p.time = Math.round(time);
        const note = body.querySelector(`[data-date="${x.dataset.point}"]`);
        if (note) note.textContent = dateOf(p.time);
      }
      d.points = d.points.map((q, i) => (i === +x.dataset.point ? p : q));
    } else if (x.dataset.level) {
      if (x.dataset.part === "on") editLevel(+x.dataset.level, { on: x.checked });
      else if (x.value !== "" && Number.isFinite(+x.value)) editLevel(+x.dataset.level, { v: +x.value });
      else return;
    } else if (x.dataset.slope) {
      const n = x.dataset.slope === "candles" ? +x.value : candles();
      const per = x.dataset.slope === "per" ? +x.value : perCandle();
      if (x.value === "" || !Number.isFinite(n) || !Number.isFinite(per) || !n || (isLog() && per <= -100)) return;
      const math = mathFor(d, pane.chartMath);
      const price = fromV(toV(d.points[0].price, math) + n * (isLog() ? Math.log1p(per / 100) : per), math);
      const time = x.dataset.slope === "candles" ? pane.timeOfLogical(pane.logicalOf(d.points[0].time) + n) : d.points[1].time;
      if (time == null || !Number.isFinite(price)) return;
      d.points = [d.points[0], { ...d.points[1], time: Math.round(time), price }];
    } else if (x.dataset.vis) {
      const u = x.dataset.vis,
        part = x.dataset.part;
      const value = part === "on" ? x.checked : Math.max(1, Math.round(+x.value) || 1);
      d.vis = { ...d.vis, [u]: { ...d.vis?.[u], [part]: value } };
    } else return;
    show(d);
  };
  render();
}
