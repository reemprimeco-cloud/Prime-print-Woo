export const ALL_STAGES = ['new', 'artwork', 'proof', 'approved', 'production', 'ready', 'delivery', 'delivered'] as const;
export type Stage = typeof ALL_STAGES[number] | 'quote' | 'cancelled';
export type FlowOrder = { proofRequired: boolean; deliveryMethod: 'delivery' | 'pickup' | 'digital' };

/**
 * The steps this particular order goes through.
 * - no proof for this order: the proof and approved stages are skipped
 * - pickup: there is no delivery stage (Ready, then picked up = delivered)
 */
export function flowFor(o: FlowOrder): Stage[] {
  if (o.deliveryMethod === 'digital') return ['new', 'delivered'];   // downloads only: paid, then delivered by the download link
  return ALL_STAGES.filter(s => (o.proofRequired || (s !== 'proof' && s !== 'approved')) && (o.deliveryMethod === 'delivery' || s !== 'delivery'));
}
export const isFinal = (s: Stage) => s === 'delivered' || s === 'cancelled';
export function nextStage(o: FlowOrder & { stage: Stage }): Stage | null {
  const f = flowFor(o), i = f.indexOf(o.stage);
  return i >= 0 && i < f.length - 1 ? f[i + 1] : null;
}
