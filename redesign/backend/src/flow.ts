export const ALL_STAGES = ['new', 'artwork', 'proof', 'approved', 'production', 'ready', 'delivery', 'delivered'] as const;
export type Stage = typeof ALL_STAGES[number] | 'quote' | 'cancelled';
export type FlowOrder = { proofRequired: boolean; deliveryMethod: 'delivery' | 'pickup' | 'digital' };

/**
 * The steps this particular order goes through. Production, pickup and delivery run in Prime Flow, so the store only knows three:
 * received (new) → in production (sent to Prime Flow) → completed (delivered). A proof, when the order needs one, comes before production.
 * artwork, ready and delivery stay in ALL_STAGES only so that older orders and the database type still read.
 */
export function flowFor(o: FlowOrder): Stage[] {
  if (o.deliveryMethod === 'digital') return ['new', 'delivered'];   // downloads only: paid, then delivered by the download link
  return o.proofRequired ? ['new', 'proof', 'approved', 'production', 'delivered'] : ['new', 'production', 'delivered'];
}
export const isFinal = (s: Stage) => s === 'delivered' || s === 'cancelled';
export function nextStage(o: FlowOrder & { stage: Stage }): Stage | null {
  const f = flowFor(o), i = f.indexOf(o.stage);
  return i >= 0 && i < f.length - 1 ? f[i + 1] : null;
}
