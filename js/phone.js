// Phones: the chart fills the screen, the icon rail becomes a menu along the bottom, and panels
// open over the chart. The look is in css/app.css under the same screen-size rule.
const small = matchMedia("(max-width: 700px), (max-height: 500px) and (pointer: coarse)");
export const isPhone = () => small.matches;

export function initPhone(app) {
  const draw = document.querySelector("#phoneDraw");
  const show = (on) => {
    document.body.classList.toggle("draw-open", on);
    draw.classList.toggle("on", on);
    draw.setAttribute("aria-pressed", String(on));
    if (!on) app.setTool("cursor");
  };
  draw.onclick = () => {
    const on = !document.body.classList.contains("draw-open");
    if (on) app.panels.closeSheets();
    show(on);
  };
  // turned to computer size (a tablet, a resized window): the tools are back in their usual place
  small.addEventListener("change", () => { if (!small.matches) show(false); });
}
