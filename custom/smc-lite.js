// This source code is subject to the terms of the Mozilla Public License 2.0 at https://mozilla.org/MPL/2.0/
// © Pmgjiv
//
// FluidTrades - SMC Lite: supply and demand zones from swing highs and lows. A zone that price
// closes through turns into a BOS (break of structure) line.
// Converted from Pine Script v5 to a Quant Terminal indicator.
//
// A swing is only known "Swing High/Low Length" bars after it happens, so its zone appears then.
//
// What is different from the original:
// - SUPPLY and DEMAND text sits at the right edge of its zone, so it stays visible on a phone.
// - White labels follow the theme's text colour, so they can be read on a light look.
// - Four signal outputs (new zone, break) were added for alerts.

const rgba = (hex, alpha) => {
  const n = parseInt(String(hex).slice(1, 7), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
};
const readable = (hex) => (String(hex).toLowerCase() === "#ffffff" ? "text" : hex);
const MAX = 500; // the original's drawing limit: the newest are kept

export default {
  name: "FluidTrades - SMC Lite (SMC Lite)",
  overlay: true,
  inputs: [
    { key: "swingLength", label: "Swing High/Low Length", type: "int", default: 10, min: 1, max: 50, group: "Settings" },
    { key: "history", label: "History To Keep", type: "int", default: 20, min: 5, max: 50, group: "Settings", legend: false },
    { key: "boxWidth", label: "Supply/Demand Box Width", type: "float", default: 2.5, min: 1, max: 10, group: "Settings", legend: false },
    { key: "showZigzag", label: "Show Zig Zag", type: "bool", default: false, group: "Visual Settings" },
    { key: "showSwingLabels", label: "Show Price Action Labels", type: "bool", default: false, group: "Visual Settings" },
    { key: "supplyColor", label: "Supply", type: "color", default: "#ededed", group: "Visual Settings", legend: false },
    { key: "demandColor", label: "Demand", type: "color", default: "#00ffff", group: "Visual Settings", legend: false },
    { key: "outlineColor", label: "Outline", type: "color", default: "#ffffff", group: "Visual Settings", legend: false },
    { key: "bosColor", label: "BOS Label", type: "color", default: "#ffffff", group: "Visual Settings", legend: false },
    { key: "poiColor", label: "POI Label", type: "color", default: "#ffffff", group: "Visual Settings", legend: false },
    { key: "swingColor", label: "Price Action Label", type: "color", default: "#787b86", group: "Visual Settings", legend: false },
    { key: "zigzagColor", label: "Zig Zag", type: "color", default: "#787b86", group: "Visual Settings", legend: false },
  ],
  outputs: [
    { key: "newSupply", label: "New supply zone", color: "#ededed", signal: true },
    { key: "newDemand", label: "New demand zone", color: "#00bcd4", signal: true },
    { key: "bosUp", label: "BOS up (supply broken)", color: "#089981", signal: true },
    { key: "bosDown", label: "BOS down (demand broken)", color: "#f23645", signal: true },
  ],
  calc(bars, p, ta) {
    const n = bars.length;
    const len = p.swingLength;
    const out = {};
    for (const key of ["newSupply", "newDemand", "bosUp", "bosDown"]) out[key] = new Array(n).fill(0);
    const atr = ta.atr(bars, 50);

    // A pivot: strictly beyond the bars before it, at least level with the bars after it.
    const pivot = (i, key, sign) => {
      const c = i - len;
      if (c - len < 0) return null;
      const v = sign * bars[c][key];
      for (let k = c - len; k < c; k++) if (sign * bars[k][key] >= v) return null;
      for (let k = c + 1; k <= i; k++) if (sign * bars[k][key] > v) return null;
      return bars[c][key];
    };

    const side = (type) => ({ type, values: [0, 0, 0, 0, 0], zones: new Array(p.history).fill(null) });
    const supply = side(1), demand = side(-1);
    const breaks = [];
    const labels = [];

    const addZone = (s, i) => {
      const height = atr[i] * (p.boxWidth / 10);
      const top = s.type === 1 ? s.values[0] : s.values[0] + height;
      const bottom = top - height;
      const poi = (top + bottom) / 2;
      // too close to a zone that is still standing (2 x ATR either side of its middle)
      if (s.zones.some((z) => z && Math.abs(poi - (z.top + z.bottom) / 2) <= atr[i] * 2)) return;
      if (!Number.isFinite(poi)) return;
      s.zones.unshift({ x: i - len, top, bottom });
      s.zones.pop();
      out[s.type === 1 ? "newSupply" : "newDemand"][i] = 1;
    };

    const breakZones = (s, i) => {
      const close = bars[i].close;
      s.zones.forEach((z, k) => {
        if (!z || !(s.type === 1 ? close >= z.top : close <= z.bottom)) return;
        breaks.push({ x1: z.x, x2: i, y: (z.top + z.bottom) / 2, type: s.type });
        s.zones[k] = null;
        out[s.type === 1 ? "bosUp" : "bosDown"][i] = 1;
      });
    };

    const swingLabel = (s, i) => {
      const higher = s.values[0] >= s.values[1];
      labels.push({
        x: i - len, y: s.values[0], text: s.type === 1 ? (higher ? "HH" : "LH") : higher ? "HL" : "LL",
        position: s.type === 1 ? "above" : "below", color: p.swingColor, size: "tiny",
      });
    };

    // zig zag
    const zig = [];
    let up = false, lastLow = n ? bars[0].high * 100 : 0, lastHigh = 0, timeLow = 0, timeHigh = 0, current = -1;
    const draw = () => (current = zig.push({ x1: timeHigh - len, y1: lastHigh, x2: timeLow - len, y2: lastLow }) - 1);
    const redraw = () => {
      if (current >= 0) zig[current] = null;
      draw();
    };

    for (let i = 0; i < n; i++) {
      const high = pivot(i, "high", 1);
      const low = high === null ? pivot(i, "low", -1) : null;
      const s = high !== null ? supply : low !== null ? demand : null;
      if (s) {
        s.values.unshift(high ?? low);
        s.values.pop();
        if (p.showSwingLabels) swingLabel(s, i);
        addZone(s, i);
      }
      breakZones(supply, i);
      breakZones(demand, i);

      if (!p.showZigzag || i < len) continue;
      // the bar `len` back is the lowest / highest of the last 2 x len + 1
      const then = bars[i - len];
      let isMin = true, isMax = true;
      for (let k = Math.max(0, i - 2 * len); k <= i; k++) {
        if (bars[k].low < then.low) isMin = false;
        if (bars[k].high > then.high) isMax = false;
      }
      if (up) {
        if (isMin && then.low < lastLow) (lastLow = then.low), (timeLow = i), redraw();
        if (isMax && then.high > lastLow) (lastHigh = then.high), (timeHigh = i), (up = false), draw();
      }
      if (!up) {
        if (isMax && then.high > lastHigh) (lastHigh = then.high), (timeHigh = i), redraw();
        if (isMin && then.low < lastHigh) {
          (lastLow = then.low), (timeLow = i), (up = true), draw();
          if (isMax && then.high > lastLow) (lastHigh = then.high), (timeHigh = i), (up = false), draw();
        }
      }
    }

    const boxes = [], lines = [];
    for (const b of breaks) {
      const color = b.type === 1 ? p.supplyColor : p.demandColor;
      boxes.push({ x1: b.x1, x2: b.x2, y1: b.y, y2: b.y, border: rgba(p.outlineColor, 0.25), color: rgba(color, 0.3), text: "BOS", textColor: readable(p.bosColor), align: "center", size: "small" });
    }
    for (const s of [supply, demand])
      for (const z of s.zones) {
        if (!z) continue;
        const mid = (z.top + z.bottom) / 2;
        const color = s.type === 1 ? p.supplyColor : p.demandColor;
        boxes.push({ x1: z.x, x2: n - 1, y1: z.top, y2: z.bottom, extend: "right", color: rgba(color, 0.3), border: rgba(p.outlineColor, 0.25), text: s.type === 1 ? "SUPPLY" : "DEMAND", textColor: readable(p.poiColor), size: "small" });
        boxes.push({ x1: z.x, x2: n - 1, y1: mid, y2: mid, extend: "right", border: rgba(p.poiColor, 0.1), text: "POI", textColor: readable(p.poiColor), align: "left", size: "small" });
      }
    for (const z of zig) if (z) lines.push({ ...z, color: p.zigzagColor, width: 2 });

    return { ...out, drawings: { boxes: boxes.slice(-MAX), lines: lines.slice(-MAX), labels: labels.slice(-MAX) } };
  },
};
