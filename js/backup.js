// One file with everything kept in this browser, to keep safe or to move to another device.
import { download } from "./api.js";
import { isPhone } from "./phone.js";
import { TOOL_BY_ID } from "./drawings.js";
import * as drawStore from "./draw-store.js";
import { readTemplates, addTemplates } from "./templates.js";

const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
const store = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);

export const backupText = (app) =>
  JSON.stringify({
    kind: "terminal-backup",
    version: 1,
    state: app.state,
    drawings: drawStore.readAll(),
    templates: readTemplates(),
    alerts: read("qt-alerts", []),
    custom: read("qt-custom", {}),
  });

const addDrawings = (drawings) => drawStore.restoreBackup(JSON.stringify({ kind: "drawings-backup", drawings }), new Set(Object.keys(TOOL_BY_ID)));

// An iPhone's share sheet can save to Files, which also works from the Home Screen app.
async function saveFile(name, text) {
  const file = new File([text], name, { type: "application/json" });
  if (isPhone() && navigator.canShare?.({ files: [file] })) {
    try {
      return await navigator.share({ files: [file] });
    } catch (e) {
      if (e.name === "AbortError") return;
    }
  }
  download(name, text, "application/json");
}

function restore(app, text) {
  const data = JSON.parse(text);
  if (data?.kind === "drawings-backup") {
    const n = drawStore.restoreBackup(text, new Set(Object.keys(TOOL_BY_ID)));
    for (const p of app.panes) p.showDrawings();
    app.closeModal();
    return app.toast(`Restored ${n} drawing${n === 1 ? "" : "s"}.`);
  }
  if (data?.kind !== "terminal-backup" || !isObject(data.state)) throw new Error("That isn't a backup from this terminal.");
  const code = Object.keys(data.custom || {}).length;
  const warning = code ? `\n\nIt also adds ${code} custom indicator${code === 1 ? "" : "s"}. They are programs that run in this page, so only restore a file you made.` : "";
  if (!confirm(`Replace the chart tabs, indicators, watchlists, settings and paper account here with the ones in this file? Drawings, templates and alerts are added to what you have.${warning}`)) return;

  addDrawings(isObject(data.drawings) ? data.drawings : {});
  if (Array.isArray(data.templates)) addTemplates(data.templates.filter((t) => t?.id && t.name && (t.kind === "ind" ? Array.isArray(t.indicators) : Array.isArray(t.panes))));
  if (Array.isArray(data.alerts)) {
    const ids = new Set(data.alerts.map((a) => a.id));
    store("qt-alerts", [...read("qt-alerts", []).filter((a) => !ids.has(a.id)), ...data.alerts]);
  }
  if (code) store("qt-custom", { ...read("qt-custom", {}), ...data.custom });
  store("qt-state", { ...read("qt-state", {}), ...data.state });
  // start again from what was just written, without the old screen saving itself over it
  clearTimeout(app.saveTimer);
  app.savedJson = null;
  location.reload();
}

export function openBackup(app) {
  const iphoneBrowser = navigator.standalone === false;
  const card = app.modal(
    "Backup and restore",
    `<p class="muted">Your charts, indicators, drawings, templates, watchlists and alerts are kept only in this browser. Save a backup file now and then, or to move them to another device.</p>` +
      (iphoneBrowser
        ? `<p><b>On iPhone:</b> Safari can delete them if you use Safari for 7 days without visiting this site. Save a backup, add the site to your Home Screen (Share, then Add to Home Screen), and restore the file inside that app.</p>`
        : "") +
      `<p class="muted">The file includes your alert links, so keep it private.</p>
      <div class="backup-row"><button type="button" class="btn primary" id="bkSave">Save backup file</button><button type="button" class="btn" id="bkLoad">Restore from file</button></div>
      <input type="file" id="bkFile" accept=".json,application/json" hidden>`,
  );
  card.querySelector("#bkSave").onclick = () => {
    app.persist(); // take what's on screen right now
    saveFile(`terminal-backup-${new Date().toISOString().slice(0, 10)}.json`, backupText(app));
  };
  const file = card.querySelector("#bkFile");
  card.querySelector("#bkLoad").onclick = () => file.click();
  file.onchange = async () => {
    try {
      restore(app, await file.files[0].text());
    } catch (e) {
      app.toast(e instanceof SyntaxError ? "That file can't be read." : e.message, "err");
    }
    file.value = "";
  };
}
