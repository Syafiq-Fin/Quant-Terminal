// Puts futures data (funding payments, open interest) onto chart bars. Runs in the browser and in
// Node. The data rides on the bars themselves, so it survives slicing in the strategy tester.

export const FUTURES_IDS = ["funding", "openinterest"];

export const withFutures = (bars, futures) => bars.map((b) => ({ ...b, futures }));

// When each bar ends: the next bar's start; the last bar runs as long as the one before it.
function ends(bars) {
  const n = bars.length;
  const step = n > 1 ? bars[n - 1].time - bars[n - 2].time : 86400;
  return bars.map((b, i) => (i + 1 < n ? bars[i + 1].time : b.time + step));
}

// Each bar's funding: the payment made inside it (the average when there are several, as on daily
// bars), otherwise the last payment before it.
export function fundingOnBars(bars, points) {
  const end = ends(bars);
  let j = 0, last = NaN;
  return bars.map((b, i) => {
    let sum = 0, n = 0;
    for (; j < points.length && points[j][0] < end[i]; j++) {
      last = points[j][1];
      if (points[j][0] >= b.time) { sum += last; n++; }
    }
    return n ? sum / n : last;
  });
}

// Each bar's open interest: the newest count taken by the time the bar closed.
export function oiOnBars(bars, points) {
  const end = ends(bars);
  let j = 0, last = NaN;
  return bars.map((_, i) => {
    for (; j < points.length && points[j][0] <= end[i]; j++) last = points[j][1];
    return last;
  });
}
