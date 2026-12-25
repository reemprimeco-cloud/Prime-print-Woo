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
export function promisedAt(o: { /** the latest "ready on" day of a pre-order in it, as YYYY-MM-DD */ readyOn?: string | null; digital: boolean; paidAt: Date | null; waitingForFile: boolean; lastFileAt: Date | null }): Date | null {
  if (o.digital || !o.paidAt || o.waitingForFile) return null;
  const usual = afterWorkingHours(o.lastFileAt && o.lastFileAt > o.paidAt ? o.lastFileAt : o.paidAt);
  const ready = o.readyOn ? new Date(`${o.readyOn}T18:00:00+03:00`) : null;   // the end of that working day; orders after it get the usual 48 hours
  return ready && ready > usual ? ready : usual;
}
