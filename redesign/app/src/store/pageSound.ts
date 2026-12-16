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
  // paper is crackly, not hissy: soft noise made of many tiny random fibre "ticks" of different sizes
  const n = Math.floor(c.sampleRate * 0.6), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    const tick = Math.random() < 0.035 ? (Math.random() * 2 - 1) * (0.5 + Math.random()) : 0;
    lp = lp * 0.6 + (w * 0.18 + tick) * 0.4;
    d[i] = lp;
  }
  return (noise = b);
};

/** `power` 0..1: how firmly the page is turned (0 is a whisper). Very quiet and short on purpose. */
export function flipSound(power = 1) {
  if (!on || !ctx || ctx.state !== 'running') return;
  const c = ctx, t = c.currentTime, vol = 0.03 * Math.max(0.4, Math.min(1, power));
  // a quick dry "frrt" as the page lifts and slides: short, with a little rustle trailing off
  const src = c.createBufferSource(); src.buffer = buffer(c); src.playbackRate.value = 0.9 + Math.random() * 0.2;
  const band = c.createBiquadFilter(); band.type = 'bandpass'; band.Q.value = 0.6;
  band.frequency.setValueAtTime(1100, t); band.frequency.exponentialRampToValueAtTime(2300, t + 0.14); band.frequency.exponentialRampToValueAtTime(1300, t + 0.42);
  const soft = c.createBiquadFilter(); soft.type = 'lowpass'; soft.frequency.value = 3200; soft.Q.value = 0.3;
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.05); g.gain.linearRampToValueAtTime(vol * 0.55, t + 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.46);
  src.connect(band); band.connect(soft); soft.connect(g); g.connect(c.destination);
  src.start(t, Math.random() * 0.1, 0.5); src.stop(t + 0.5);
}
