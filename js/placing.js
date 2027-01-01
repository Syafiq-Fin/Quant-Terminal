// Placing and handling drawings: the aiming crosshair on touch screens, press-and-drag with a
// mouse, and the small bar for the selected drawing.
import { TOOL_BY_ID } from "./drawings.js";

const coarse = () => matchMedia("(pointer: coarse)").matches;
const clamp = (v, max) => Math.max(0, Math.min(v, max));

const plot = (pane) => ({ w: pane.chart.timeScale().width(), h: pane.chart.panes()[0].getHeight() });
const local = (pane, p) => {
  const r = pane.chartEl.getBoundingClientRect();
  return { x: p.clientX - r.left, y: p.clientY - r.top };
};
const click = (pane, at, mods) => ({ point: at, logical: pane.chart.timeScale().coordinateToLogical(at.x), paneIndex: 0, mods });

// Tool picked or put away: show or hide the crosshair (in the middle of the price chart).
export function setAim(pane, tool) {
  const want = coarse() && !!TOOL_BY_ID[tool]?.points;
  if (want && !pane.aim) {
    const { w, h } = plot(pane);
    pane.aim = { x: w / 2, y: h / 2 };
  } else if (!want) pane.aim = null;
  if (pane.hint) {
    pane.hint.classList.toggle("hidden", !pane.aim);
    if (pane.aim) pane.hint.style.top = `${plot(pane).h - 34}px`; // clear of the header at the top
  }
  pane.drawings.update();
}

// Move the loose end of a half-placed drawing to `at`.
function preview(pane, at) {
  const pts = pane.drawings.temp?.points;
  const pt = pts && pane.adjustPoint(pane.pointAt(click(pane, at)), pts.at(-2), {});
  if (pt) pts[pts.length - 1] = pt;
  pane.drawings.update();
}

// A finger doesn't point at the spot: dragging anywhere moves the crosshair by the same amount,
// so nothing is hidden under it, and a tap drops the point where the crosshair is.
export function aimTouch(pane, e) {
  if (!TOOL_BY_ID[pane.app.tool]?.points) return false;
  e.stopPropagation(); // the chart mustn't scroll
  e.preventDefault(); // and no imitation mouse click
  if (e.touches.length > 1) return true;
  if (!pane.aim) setAim(pane, pane.app.tool);
  const t = e.touches[0];
  const start = { x: t.clientX, y: t.clientY },
    from = { ...pane.aim };
  let moved = false;
  const move = (ev) => {
    ev.preventDefault();
    const dx = ev.touches[0].clientX - start.x,
      dy = ev.touches[0].clientY - start.y;
    if (!moved && Math.hypot(dx, dy) < 8) return;
    moved = true;
    const { w, h } = plot(pane);
    pane.aim = { x: clamp(from.x + dx, w), y: clamp(from.y + dy, h) };
    preview(pane, pane.aim);
  };
  const end = (ev) => {
    window.removeEventListener("touchmove", move);
    window.removeEventListener("touchend", end);
    window.removeEventListener("touchcancel", end);
    if (!moved && ev.type === "touchend" && pane.aim) pane.onClick(click(pane, pane.aim, {}));
  };
  window.addEventListener("touchmove", move, { passive: false });
  window.addEventListener("touchend", end);
  window.addEventListener("touchcancel", end);
  return true;
}

// Mouse: besides click, click, a line can be drawn by pressing at one end and letting go at the other.
export function pressDrag(pane, e) {
  const def = TOOL_BY_ID[pane.app.tool];
  if (e.button !== 0 || def?.points !== 2 || pane.drawings.temp) return;
  const from = local(pane, e);
  const { w, h } = plot(pane);
  if (from.x > w || from.y > h) return;
  const move = (ev) => {
    const to = local(pane, ev);
    if (Math.hypot(to.x - from.x, to.y - from.y) < 8) return;
    if (!pane.drawings.temp) pane.onClick(click(pane, from, ev));
    preview(pane, { x: clamp(to.x, w), y: clamp(to.y, h) });
  };
  const up = (ev) => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
    if (!pane.drawings.temp) return; // a plain click: the click handler takes it
    const to = local(pane, ev);
    pane.onClick(click(pane, { x: clamp(to.x, w), y: clamp(to.y, h) }, ev));
    pane.skipClick = true; // the click that follows this release isn't a new point
    setTimeout(() => (pane.skipClick = false), 0);
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
}

// ---------- the bar for the selected drawing ----------
export function buildPaneExtras(pane, el) {
  pane.hint = document.createElement("div");
  pane.hint.className = "draw-hint hidden";
  pane.hint.textContent = "Drag to aim · tap to place";
  pane.selBar = document.createElement("div");
  pane.selBar.className = "draw-sel hidden";
  pane.selBar.innerHTML =
    '<button type="button" data-sel="lock"></button><button type="button" data-sel="copy">Duplicate</button><button type="button" data-sel="delete">Delete</button>';
  pane.selBar.onclick = (e) => {
    const what = e.target.closest("[data-sel]")?.dataset.sel;
    if (what === "lock") pane.toggleLock();
    if (what === "copy") pane.duplicateDrawing();
    if (what === "delete") pane.deleteSelectedDrawing();
  };
  el.append(pane.hint, pane.selBar);
}

export function syncSelBar(pane) {
  if (!pane.selBar) return;
  const d = pane.drawings.selected;
  const show = !!d && pane.app.tool === "cursor" && pane.drawReady;
  pane.selBar.classList.toggle("hidden", !show);
  if (!show) return;
  pane.selBar.style.top = `${plot(pane).h - 46}px`;
  pane.selBar.querySelector('[data-sel="lock"]').textContent = d.locked ? "🔒 Unlock" : "Lock";
  pane.selBar.querySelector('[data-sel="delete"]').disabled = !!d.locked;
}
