// Visible logical range for a chart of n bars.
// centre > 0 keeps the last `centre` candles in the middle of the screen.
// ahead: bars an indicator draws past the last candle; room is left for them, up to about half the screen.
export function viewRange(n, { reset = false, width = 160, centre = 0, ahead = 0 } = {}) {
  if (centre > 0) {
    const w = reset ? centre * 3 : Math.max(20, width);
    const mid = n - centre / 2;
    return { from: mid - w / 2, to: mid + w / 2 };
  }
  const w = Math.max(20, width);
  const room = ahead > 0 ? Math.max(8, Math.round(Math.min(ahead + 12, (reset ? 160 : w) * 0.55))) : 8;
  if (reset) return { from: Math.max(0, n - 160), to: n + room };
  return { from: n - w + room, to: n + room };
}
