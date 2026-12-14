// A highlight that slides to the active button of a group (timeframes, tab strips).
// One absolutely-positioned element per container; it follows class changes and resizes.
// variant "pill" fills the active button, "line" underlines it.
export function attachGlider(container, activeSelector, variant = "pill") {
  if (!container) return null;
  const glider = document.createElement("span");
  glider.className = `glider glider-${variant}`;
  glider.setAttribute("aria-hidden", "true");
  container.appendChild(glider);
  let placed = false;

  const place = () => {
    const el = container.querySelector(activeSelector);
    if (!el || !el.offsetWidth) {
      glider.style.opacity = "0";
      return;
    }
    glider.style.opacity = "";
    glider.style.width = `${el.offsetWidth}px`;
    if (variant === "pill") {
      glider.style.height = `${el.offsetHeight}px`;
      glider.style.transform = `translate(${el.offsetLeft}px, ${el.offsetTop}px)`;
    } else {
      glider.style.transform = `translateX(${el.offsetLeft}px)`;
    }
    // the first placement jumps; only later moves glide
    if (!placed) {
      placed = true;
      requestAnimationFrame(() => glider.classList.add("ready"));
    }
  };

  const ro = new ResizeObserver(() => {
    for (const child of container.children) if (child !== glider) ro.observe(child);
    place();
  });
  ro.observe(container);
  // only class changes matter, so the glider's own style updates never re-trigger this
  new MutationObserver(place).observe(container, {
    attributes: true,
    attributeFilter: ["class"],
    childList: true,
    subtree: true,
  });
  document.fonts?.ready.then(place);
  place();
  return glider;
}
