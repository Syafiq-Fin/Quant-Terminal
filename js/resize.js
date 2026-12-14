// Drag handles for the bottom panel (height) and the side panel (width). Sizes are kept in localStorage.

export const LIMITS = {
  bottom: { min: 120, keepChart: 160, fallback: 320 },
  side: { min: 220, keepChart: 452, fallback: 320 },
  // keepChart = 360px of chart plus the drawing bar and icon rail. The code editor starts wide: about 45% of the area, at least 480px
  sideWide: { min: 480, keepChart: 452, fallback: (avail) => Math.max(480, Math.round(avail * 0.45)) },
};

// Clamp a dragged size so the panel stays usable and the chart keeps at least `keepChart` px.
export function clampSize(size, available, { min, keepChart }) {
  const max = Math.max(min, available - keepChart);
  return Math.round(Math.min(max, Math.max(min, size)));
}

function load(key, fallback) {
  try { return Number(localStorage.getItem(key)) || fallback; } catch { return fallback; }
}
function save(key, v) {
  try { localStorage.setItem(key, String(v)); } catch { /* storage off */ }
}

// axis "y": handle on the panel's top edge, dragging up makes it taller. axis "x": handle on the left edge.
// `key` and `limits` may be functions, so one panel can keep a separate saved size per content (side panel).
// Returns { reload } to re-apply the saved size after the key or limits change.
export function makeResizable(panel, container, { axis, key, limits, onResize }) {
  const prop = axis === "y" ? "height" : "width";
  const avail = () => (axis === "y" ? container.clientHeight : container.clientWidth);
  const keyOf = () => (typeof key === "function" ? key() : key);
  const limitsOf = () => (typeof limits === "function" ? limits() : limits);
  const fallbackOf = () => {
    const f = limitsOf().fallback;
    return typeof f === "function" ? f(avail()) : f;
  };
  const apply = (v) => {
    const px = `${clampSize(v, avail(), limitsOf())}px`;
    panel.style[prop] = px;
    panel.style.setProperty("--panel-size", px);
  };
  const reload = () => apply(load(keyOf(), fallbackOf()));
  reload();

  const handle = document.createElement("div");
  handle.className = `resize-handle resize-${axis}`;
  handle.title = "Drag to resize, double-click to reset";
  panel.prepend(handle);

  handle.addEventListener("pointerdown", (e) => {
    if (panel.classList.contains("collapsed") || panel.classList.contains("closed")) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const start = axis === "y" ? e.clientY : e.clientX,
      startSize = panel.getBoundingClientRect()[prop];
    document.body.classList.add(`resizing-${axis}`);
    const move = (ev) => {
      const now = axis === "y" ? ev.clientY : ev.clientX;
      apply(startSize + (start - now));
      onResize?.();
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      document.body.classList.remove(`resizing-${axis}`);
      save(keyOf(), parseFloat(panel.style[prop]));
      onResize?.();
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  });
  handle.addEventListener("dblclick", () => {
    apply(fallbackOf());
    save(keyOf(), parseFloat(panel.style[prop]));
    onResize?.();
  });
  window.addEventListener("resize", () => apply(parseFloat(panel.style[prop]) || fallbackOf()));
  return { reload };
}
