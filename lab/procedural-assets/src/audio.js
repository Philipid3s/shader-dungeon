import { mulberry32 } from './util.js';
// Pure-synthesis SFX: oscillators + noise + ADSR. Context is created on first user gesture.
let ctx, master, noiseBuf, amb;
export function startAudio(seed) {
  if (ctx) return ctx.resume();
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.gain.value = 0.4; master.connect(ctx.destination);
  const r = mulberry32(seed ^ 0xa0d10);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
  return ctx.resume();
}
export const audioState = () => (ctx ? ctx.state : 'none');
// ADSR on a gain node, times in seconds
function env(g, t, a, dcy, s, rel, peak = 1) {
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + a);
  g.gain.linearRampToValueAtTime(peak * s, t + a + dcy);
  g.gain.setValueAtTime(peak * s, t + a + dcy);
  g.gain.linearRampToValueAtTime(0, t + a + dcy + rel);
}
function noiseSrc(loop) { const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = loop; return n; }
export function footstep() {
  if (!ctx) return;
  const t = ctx.currentTime, n = noiseSrc(false), f = ctx.createBiquadFilter(), g = ctx.createGain();
  f.type = 'lowpass'; f.frequency.value = 500 + 300; // deterministic freq
  env(g, t, 0.003, 0.04, 0.2, 0.08, 0.9);
  n.connect(f); f.connect(g); g.connect(master); n.start(t, 0, 0.2);
  const o = ctx.createOscillator(), og = ctx.createGain();
  o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.1);
  env(og, t, 0.002, 0.03, 0.3, 0.07, 0.6); o.connect(og); og.connect(master); o.start(t); o.stop(t + 0.2);
}
export function laser() {
  if (!ctx) return;
  const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(1400, t); o.frequency.exponentialRampToValueAtTime(120, t + 0.25);
  env(g, t, 0.005, 0.05, 0.4, 0.2, 0.5);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.3);
}
export function ambience(on) {
  if (!ctx) return;
  if (!on) { if (amb) { amb.stop(); amb = null; } return; }
  if (amb) return;
  const t = ctx.currentTime, g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
  const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), n = noiseSrc(true), f = ctx.createBiquadFilter();
  o1.type = 'sawtooth'; o1.frequency.value = 55; o2.type = 'square'; o2.frequency.value = 55.7;
  f.type = 'lowpass'; f.frequency.value = 220;
  lfo.frequency.value = 6; lg.gain.value = 40; lfo.connect(lg); lg.connect(f.frequency);
  const ng = ctx.createGain(); ng.gain.value = 0.15; n.connect(ng); ng.connect(f);
  o1.connect(f); o2.connect(f); f.connect(g); g.connect(master);
  env(g, t, 1.5, 0.1, 1, 0.1, 0.18); // slow attack, sustain
  [o1, o2, lfo, n].forEach((x) => x.start(t));
  amb = { stop() { g.gain.cancelScheduledValues(ctx.currentTime); g.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.3); setTimeout(() => [o1, o2, lfo, n].forEach((x) => x.stop()), 400); } };
}
