// [JR] Multi Bollinger Heat Bands - EMA/Breakout options, by JayRogers.
// Three stacked Bollinger Bands to show the "heat" of a move, plus breakout arrows at a wider multiplier.
// Converted from the Pine Script study to a Quant Terminal indicator.
//
// What is different from the original:
// - The breakout triangles are arrows (the terminal has no triangle shape).
// - The basis line is a lighter blue than navy, so it can be seen on a dark chart.
// - The two breakouts are also signal outputs, so you can set alerts on them.

const PRICES = ["high", "low", "close", "open", "hl2", "hlc3", "ohlc4"];
const RED = "#ff5252", GREEN = "#4caf50";

export default {
  name: "[JR] Multi Bollinger Heat Bands - EMA/Breakout (MBHB_EBO)",
  overlay: true,
  inputs: [
    { key: "useEma", label: "Use EMA Basis?", type: "bool", default: false },
    { key: "length", label: "Bollinger Length", type: "int", default: 20, min: 1, max: 500 },
    { key: "source", label: "Bollinger Source", type: "source", default: "close" },
    { key: "mult", label: "Base Multiplier", type: "float", default: 2, min: 0.001, max: 50 },
    { key: "step", label: "Multiplier Increment", type: "float", default: 0.5, min: 0.001, max: 2 },
    { key: "breakMult", label: "Breakout Multiplier", type: "float", default: 2.7, min: 0.001, max: 50 },
    { key: "highSource", label: "High Break Source", type: "select", options: PRICES, default: "high", legend: false },
    { key: "lowSource", label: "Low Break Source", type: "select", options: PRICES, default: "low", legend: false },
  ],
  outputs: [
    { key: "basis", label: "Basis Line", color: "#5c6bc0" },
    { key: "upIn", label: "Upper Band Inner", color: "#ff525240" },
    { key: "upMid", label: "Upper Band Middle", color: "#ff525250" },
    { key: "upOut", label: "Upper Band Outer", color: "#ff525266" },
    { key: "loIn", label: "Lower Band Inner", color: "#4caf5040" },
    { key: "loMid", label: "Lower Band Middle", color: "#4caf5050" },
    { key: "loOut", label: "Lower Band Outer", color: "#4caf5066" },
    { key: "highBreak", label: "High Breakout", color: RED, signal: true },
    { key: "lowBreak", label: "Low Breakout", color: GREEN, signal: true },
  ],
  calc(bars, p, ta) {
    const source = ta.source(bars, p.source);
    const basis = (p.useEma ? ta.ema : ta.sma)(source, p.length);
    const dev = ta.stdev(source, p.length);
    const band = (k) => basis.map((v, i) => v + k * dev[i]);
    const hi = ta.source(bars, p.highSource), lo = ta.source(bars, p.lowSource);
    const highBreak = basis.map((v, i) => (hi[i] >= v + p.breakMult * dev[i] ? 1 : 0));
    const lowBreak = basis.map((v, i) => (lo[i] <= v - p.breakMult * dev[i] ? 1 : 0));
    const markers = [];
    bars.forEach((b, i) => {
      if (highBreak[i]) markers.push({ time: b.time, position: "aboveBar", shape: "arrowDown", color: RED, output: "highBreak" });
      if (lowBreak[i]) markers.push({ time: b.time, position: "belowBar", shape: "arrowUp", color: GREEN, output: "lowBreak" });
    });
    return {
      basis,
      upIn: band(p.mult), upMid: band(p.mult + p.step), upOut: band(p.mult + 2 * p.step),
      loIn: band(-p.mult), loMid: band(-(p.mult + p.step)), loOut: band(-(p.mult + 2 * p.step)),
      highBreak, lowBreak, markers,
      fills: [
        { from: "upIn", to: "upMid", color: "rgba(255,82,82,0.1)" },
        { from: "upMid", to: "upOut", color: "rgba(255,82,82,0.2)" },
        { from: "loIn", to: "loMid", color: "rgba(76,175,80,0.1)" },
        { from: "loMid", to: "loOut", color: "rgba(76,175,80,0.2)" },
      ],
    };
  },
};
