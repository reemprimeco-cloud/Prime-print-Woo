/**
 * When an order was promised: 48 hours after the shop has what it needs (the payment and the customer's file), Fridays not counted, in Kuwait time.
 * The clock is worked out from times that are already saved; nothing is stored. No promise is made up: an order still waiting for its file has none.
 */
const HOUR = 3_600_000, DAY = 24 * HOUR, KUWAIT = 3 * HOUR;   // Kuwait has no summer time
export const PROMISE_HOURS = 48;

/** `hours` after `start`, skipping every Friday (the shop is closed). */
export function afterWorkingHours(start: Date, hours = PROMISE_HOURS): Date {
  let t = start.getTime() + KUWAIT, left = hours * HOUR;   // local clock, read with the UTC methods
  for (;;) {
    const midnight = (Math.floor(t / DAY) + 1) * DAY;
    if (new Date(t).getUTCDay() !== 5) { const room = midnight - t; if (left <= room) return new Date(t + left - KUWAIT); left -= room; }
    t = midnight;
  }
}

/** The due time, or null when there is no promise yet (not paid, waiting for a file) or none at all (downloads). */
export function promisedAt(o: { digital: boolean; paidAt: Date | null; waitingForFile: boolean; lastFileAt: Date | null }): Date | null {
  if (o.digital || !o.paidAt || o.waitingForFile) return null;
  return afterWorkingHours(o.lastFileAt && o.lastFileAt > o.paidAt ? o.lastFileAt : o.paidAt);
}
