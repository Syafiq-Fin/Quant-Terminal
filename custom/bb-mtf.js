// BB MTF: Bollinger Bands from a higher timeframe, drawn on the chart you're looking at.
// Converted from the Pine Script v3 study "BB MTF".
//
//   Basis  the average of the last 20 closes
//   Upper  basis + 2 standard deviations
//   Lower  basis - 2 standard deviations
//
// Pine's security(tickerid, res, ...) is the app's own Timeframe setting (bottom of the Inputs tab).
// It starts on 1D, like the script. A past bar only shows a day's bands once that day has closed;
// the newest bars show today's bands, still moving.
export default {
  name: "BB MTF",
  overlay: true,
  timeframe: "1D",
  inputs: [
    { key: "length", label: "BB Period", type: "int", default: 20, min: 1, max: 500 },
    { key: "mult", label: "BB Deviation (multiplier)", type: "float", default: 2, min: 0.1, max: 20 },
  ],
  outputs: [
    { key: "basis", label: "Basis", color: "#2962ff", lineWidth: 2 },
    { key: "upper", label: "UPPER", color: "#f23645", lineWidth: 2 },
    { key: "lower", label: "LOWER", color: "#f23645", lineWidth: 2 },
  ],
  calc(bars, p, ta) {
    const close = ta.source(bars, "close");
    const basis = ta.sma(close, p.length);
    const sd = ta.stdev(close, p.length);
    return {
      basis,
      upper: basis.map((v, i) => v + p.mult * sd[i]),
      lower: basis.map((v, i) => v - p.mult * sd[i]),
    };
  },
};
