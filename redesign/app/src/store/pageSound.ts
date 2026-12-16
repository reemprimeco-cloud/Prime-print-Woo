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
  // soft, rounded noise (more body than hiss), with a very faint fibre rustle. No sharp clicks.
  const n = Math.floor(c.sampleRate * 1.1), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
  let a = 0, b2 = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    a = a * 0.86 + w * 0.14; b2 = b2 * 0.55 + w * 0.45;
    const rustle = 0.5 + 0.5 * Math.sin(i / c.sampleRate * 2 * Math.PI * (9 + 6 * Math.sin(i / c.sampleRate * 3)));
    d[i] = (a * 1.7 + b2 * 0.35) * (0.7 + 0.3 * rustle);
  }
  return (noise = b);
};

/** `power` 0..1: how firmly the page is turned (0 is a whisper). Quiet on purpose. */
export function flipSound(power = 1) {
  if (!on || !ctx || ctx.state !== 'running') return;
  const c = ctx, t = c.currentTime, vol = 0.055 * Math.max(0.3, Math.min(1, power));
  // a long, gentle "fsshh": noise through a wide, low band that rises a little as the page lifts and relaxes as it lands
  const src = c.createBufferSource(); src.buffer = buffer(c); src.playbackRate.value = 0.85 + Math.random() * 0.2;
  const band = c.createBiquadFilter(); band.type = 'bandpass'; band.Q.value = 0.45;
  band.frequency.setValueAtTime(650, t); band.frequency.exponentialRampToValueAtTime(1700, t + 0.3); band.frequency.exponentialRampToValueAtTime(900, t + 0.72);
  const soft = c.createBiquadFilter(); soft.type = 'lowpass'; soft.frequency.value = 2600; soft.Q.value = 0.3;   // no bright hiss
  const body = c.createBiquadFilter(); body.type = 'highpass'; body.frequency.value = 250;
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.18); g.gain.linearRampToValueAtTime(vol * 0.9, t + 0.4); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.78);
  src.connect(band); band.connect(soft); soft.connect(body); body.connect(g); g.connect(c.destination);
  src.start(t, Math.random() * 0.25, 0.85); src.stop(t + 0.86);
  // the landing: only the faintest muffled pat of paper on paper
  const at = t + 0.62;
  const pat = c.createBufferSource(); pat.buffer = buffer(c);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
  const pg = c.createGain(); pg.gain.setValueAtTime(0.0001, at); pg.gain.linearRampToValueAtTime(vol * 0.5, at + 0.02); pg.gain.exponentialRampToValueAtTime(0.0001, at + 0.13);
  pat.connect(lp); lp.connect(pg); pg.connect(c.destination); pat.start(at, 0.2, 0.15);
}
