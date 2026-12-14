import { TOOLS } from "./drawings.js";

// The floating "favourites" drawing bar over the top of the chart area. It uses the same
// app.setTool as the left drawbar, and both bars light up the active tool.
const FAVOURITES = ["trend", "ray", "hline", "channel", "rect", "fib", "measure", "long", "short", "text"];
const POS_KEY = "qt-floatbar-pos";
const SHOW_KEY = "qt-floatbar-shown";
const GRIP = '<svg viewBox="0 0 24 24"><path d="M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01" stroke-width="2.6" /></svg>';

const read = (k) => {
  try { return localStorage.getItem(k); } catch { return null; }
};
const write = (k, v) => {
  try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* storage off */ }
};

export function initFloatBar(app) {
  const grid = document.querySelector("#grid");
  const host = grid.parentElement; // .center, the bar is positioned inside it
  const bar = document.createElement("div");
  bar.id = "floatBar";
  bar.className = "fbar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Favourite drawing tools");
  const tools = FAVOURITES.map((id) => TOOLS.find((t) => t.id === id)).filter(Boolean);
  bar.innerHTML =
    `<div class="fbar-grip" title="Drag to move (double-click to reset)">${GRIP}</div>` +
    tools.map((t) => `<button data-tool="${t.id}" title="${t.label}" aria-label="${t.label}"><svg viewBox="0 0 24 24">${t.icon}</svg></button>`).join("");
  host.appendChild(bar);

  const F = {};
  let pos = null;
  try { pos = JSON.parse(read(POS_KEY)); } catch { /* none */ }
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) pos = null;

  const place = () => {
    const maxX = Math.max(0, grid.clientWidth - bar.offsetWidth - 6);
    const maxY = Math.max(0, grid.clientHeight - bar.offsetHeight - 6);
    const x = pos ? pos.x : (grid.clientWidth - bar.offsetWidth) / 2;
    const y = pos ? pos.y : 10;
    bar.style.left = `${grid.offsetLeft + Math.max(6, Math.min(x, maxX))}px`;
    bar.style.top = `${grid.offsetTop + Math.max(6, Math.min(y, maxY))}px`;
  };

  bar.onclick = (e) => {
    const id = e.target.closest("[data-tool]")?.dataset.tool;
    if (id) app.setTool(app.tool === id ? "cursor" : id);
  };

  const grip = bar.querySelector(".fbar-grip");
  grip.onpointerdown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    const dx = e.clientX - bar.offsetLeft, dy = e.clientY - bar.offsetTop;
    bar.classList.add("dragging");
    grip.onpointermove = (m) => {
      pos = { x: m.clientX - dx - grid.offsetLeft, y: m.clientY - dy - grid.offsetTop };
      place();
      // keep what the clamp settled on, not where the pointer is
      pos = { x: bar.offsetLeft - grid.offsetLeft, y: bar.offsetTop - grid.offsetTop };
    };
    const end = () => {
      grip.onpointermove = grip.onpointerup = grip.onpointercancel = null;
      bar.classList.remove("dragging");
      if (pos) write(POS_KEY, JSON.stringify(pos));
    };
    grip.onpointerup = grip.onpointercancel = end;
  };
  grip.ondblclick = () => {
    pos = null;
    write(POS_KEY, null);
    place();
  };

  new ResizeObserver(place).observe(grid);

  F.shown = read(SHOW_KEY) !== "0";
  F.sync = () => {
    bar.classList.toggle("show", F.shown);
    bar.setAttribute("aria-hidden", String(!F.shown));
    document.querySelector('#drawbar [data-act="star"]')?.classList.toggle("active", F.shown);
  };
  F.toggle = () => {
    F.shown = !F.shown;
    write(SHOW_KEY, F.shown ? "1" : "0");
    F.sync();
    place();
  };
  place();
  F.sync();
  return F;
}
