/**
 * The sound of a page turning, made in the browser (no audio file to download): a breath of paper noise that rises and fades,
 * then a soft thud when the leaf lands. Browsers only allow sound after a touch, so it starts working after the first tap on the site.
 */
let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
const KEY = 'prime-book-sound';
let on = true;
try { on = localStorage.getItem(KEY) !== 'off'; } catch { /* private mode: keep the default */ }

export const soundEnabled = () => on;
export function setSoundEnabled(v: boolean) { on = v; try { localStorage.setItem(KEY, v ? 'on' : 'off'); } catch { /* ignore */ } if (v) unlockAudio(); }

export function unlockAudio() {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch { /* no audio on this device */ }
}
const buffer = (c: AudioContext) => {
  if (noise) return noise;
  const n = Math.floor(c.sampleRate * 0.9), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
  let last = 0;
  for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; last = last * 0.55 + w * 0.45; d[i] = last * (Math.random() < 0.015 ? 1.8 : 1); }   // brown-ish noise with the odd paper crackle
  return (noise = b);
};

/** `power` 0..1: how hard the page is turned. */
export function flipSound(power = 1) {
  if (!on || !ctx || ctx.state !== 'running') return;
  const c = ctx, t = c.currentTime, vol = 0.16 * Math.max(0.35, Math.min(1, power));
  // 1) the swish: noise through a band that sweeps upward while the page lifts, then drops as it settles
  const src = c.createBufferSource(); src.buffer = buffer(c); src.playbackRate.value = 0.9 + Math.random() * 0.25;
  const band = c.createBiquadFilter(); band.type = 'bandpass'; band.Q.value = 0.7;
  band.frequency.setValueAtTime(900, t); band.frequency.exponentialRampToValueAtTime(3600, t + 0.26); band.frequency.exponentialRampToValueAtTime(1500, t + 0.62);
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 420;
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.09); g.gain.setValueAtTime(vol * 0.85, t + 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.66);
  src.connect(band); band.connect(hp); hp.connect(g); g.connect(c.destination);
  src.start(t, Math.random() * 0.2, 0.7); src.stop(t + 0.72);
  // 2) the landing: a short, soft thud and a touch of paper slap
  const at = t + 0.56;
  const o = c.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(130, at); o.frequency.exponentialRampToValueAtTime(70, at + 0.09);
  const og = c.createGain(); og.gain.setValueAtTime(0.0001, at); og.gain.exponentialRampToValueAtTime(vol * 0.75, at + 0.012); og.gain.exponentialRampToValueAtTime(0.0001, at + 0.14);
  o.connect(og); og.connect(c.destination); o.start(at); o.stop(at + 0.16);
  const slap = c.createBufferSource(); slap.buffer = buffer(c);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
  const sg = c.createGain(); sg.gain.setValueAtTime(vol * 0.55, at); sg.gain.exponentialRampToValueAtTime(0.0001, at + 0.07);
  slap.connect(lp); lp.connect(sg); sg.connect(c.destination); slap.start(at, 0.1, 0.09);
}
