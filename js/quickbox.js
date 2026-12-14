// The small Buy / Sell card on the active chart. Orders go through the paper-trading code in
// panels.js (P.quickOrder), so replay uses the replay account exactly like the panel does.
// The card lives outside the legend's HTML so the legend redrawing never interrupts typing.
// It folds down to a small bubble (click the header or the arrow) and opens again with a click.
import { isPhone } from "./phone.js";

const AMT_KEY = "qt-quick-amount";
const FOLD_KEY = "qt-quick-folded";
const MIN_W = 300, MIN_H = 230;

export function initQuickBox(app) {
  const Q = {};
  let amount = "1,000";
  let folded = false;
  try {
    amount = localStorage.getItem(AMT_KEY) || amount;
    folded = (localStorage.getItem(FOLD_KEY) ?? (isPhone() ? "1" : "0")) === "1"; // a phone starts with more chart
  } catch { /* storage off */ }

  const box = document.createElement("div");
  box.className = "qbox";
  box.innerHTML =
    '<div class="qb-head"><span class="qb-title">Paper trading <span class="qb-mode">&bull; Simulated</span></span>' +
    '<button class="qb-toggle" type="button"><svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg></button></div>' +
    '<div class="qb-body"><div class="qb-fold"><div class="qb-row"><button class="qb-sell" data-side="sell"><b>Sell</b><small>Market</small></button>' +
    '<label class="qb-amt"><span>$</span><input inputmode="decimal" aria-label="Order amount in dollars" autocomplete="off" spellcheck="false"></label>' +
    '<button class="qb-buy" data-side="buy"><b>Buy</b><small>Market</small></button></div></div></div>';
  const input = box.querySelector("input");
  input.value = amount;
  const mode = box.querySelector(".qb-mode");
  const toggle = box.querySelector(".qb-toggle");

  const setFolded = (on, save = true) => {
    folded = on;
    if (save) try { localStorage.setItem(FOLD_KEY, on ? "1" : "0"); } catch { /* storage off */ }
    box.classList.toggle("folded", on);
    box.querySelector(".qb-body").inert = on; // folded away: the buttons and amount can't be tabbed to
    toggle.title = on ? "Open the Buy / Sell box" : "Fold the Buy / Sell box away";
    toggle.setAttribute("aria-label", toggle.title);
    toggle.setAttribute("aria-expanded", String(!on));
    host?.classList.toggle("qb-folded", on);
  };

  const parse = () => Number(input.value.replace(/[,\s]/g, ""));
  input.oninput = () => {
    try { localStorage.setItem(AMT_KEY, input.value); } catch { /* storage off */ }
  };
  input.onblur = () => {
    const n = parse();
    if (n > 0) input.value = n.toLocaleString("en-US", { maximumFractionDigits: 8 });
    input.oninput();
  };
  input.onkeydown = (e) => {
    e.stopPropagation(); // typing here never opens symbol search
    if (e.key === "Enter") input.blur();
  };
  box.onmousedown = (e) => e.stopPropagation(); // clicks on the card don't reach the chart
  box.onclick = async (e) => {
    // Folded, a click anywhere on the bubble opens it; open, the header folds it.
    if (folded || e.target.closest(".qb-head")) return setFolded(!folded);
    const side = e.target.closest("[data-side]")?.dataset.side;
    if (!side) return;
    const amt = parse();
    if (!(amt > 0)) return app.toast("Type an amount in dollars first.", "err");
    await app.panels.quickOrder(side, amt);
  };

  let ro = null;
  let host = null;
  const wantShown = (pane) =>
    app.settings.quickBox !== false &&
    app.panes.length < 6 &&
    pane.el.clientWidth >= MIN_W &&
    pane.el.clientHeight >= MIN_H;

  // Put the card on the active pane; every other pane gives its room back to the legend.
  Q.sync = () => {
    const pane = app.active;
    for (const p of app.panes) {
      const on = p === pane && wantShown(p);
      p.el.classList.toggle("qb-folded", on && folded);
      if (p.el.classList.contains("has-qb") !== on) {
        p.el.classList.toggle("has-qb", on);
        p.updateLegend();
      }
    }
    if (pane && pane.el.classList.contains("has-qb")) {
      if (box.parentElement !== pane.el) pane.el.appendChild(box);
    } else box.remove();
    mode.textContent = pane?.replay ? "• Replay" : "• Simulated";
    if (pane?.el !== host) {
      ro?.disconnect();
      host = pane?.el || null;
      if (host) {
        ro = new ResizeObserver(() => Q.sync());
        ro.observe(host);
      }
    }
  };
  Q.sync();
  setFolded(folded, false);
  return Q;
}
