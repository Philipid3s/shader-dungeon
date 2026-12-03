// Pure-synthesis sound: oscillators + seeded noise + ADSR envelopes, no audio files.
// The AudioContext is created on the first user gesture (the "click to play" gate).
import { mulberry32 } from './util.js';

let ctx, master, noiseBuf, stepRnd, hum, meter;

export function startAudio(seed) {
  if (ctx) return ctx.resume();
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return Promise.resolve();
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = 0.4; master.connect(ctx.destination);
  // Stone-room reverb: a generated impulse response (seeded stereo noise with a
  // 2.4 s exponential decay and a darker tail), fed by everything on the master bus.
  const ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 2.4), ctx.sampleRate), ri = mulberry32(seed ^ 0x7e7b);
  for (let c = 0; c < 2; c++) {
    const ch = ir.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < ch.length; i++) {
      const k = i / ch.length;
      lp += (ri() * 2 - 1 - lp) * (0.6 - 0.45 * k);           // low-pass that closes over time
      ch[i] = lp * Math.pow(1 - k, 3.2) * (i < ctx.sampleRate * 0.012 ? i / (ctx.sampleRate * 0.012) : 1);
    }
  }
  const verb = ctx.createConvolver(), wet = ctx.createGain();
  verb.buffer = ir; wet.gain.value = 0.55;
  master.connect(verb); verb.connect(wet); wet.connect(ctx.destination);
  meter = ctx.createAnalyser(); meter.fftSize = 2048; master.connect(meter);
  const r = mulberry32(seed ^ 0xa0d10);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
  stepRnd = mulberry32(seed ^ 0x57e9);
  return ctx.resume();
}
export const audioState = () => (ctx ? ctx.state : 'off');
export const audioGraph = () => (ctx ? { ctx, master } : null);
// RMS level of the master bus right now (used by the smoke test to hear the music).
export function audioLevel() {
  if (!meter) return 0;
  const a = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(a);
  let s = 0; for (const v of a) s += v * v;
  return Math.sqrt(s / a.length);
}

// ADSR on a gain node, times in seconds
export function env(g, t, a, dcy, s, rel, peak = 1) {
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + a);
  g.gain.linearRampToValueAtTime(peak * s, t + a + dcy);
  g.gain.linearRampToValueAtTime(0, t + a + dcy + rel);
}
function noiseSrc(loop) { const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = loop; return n; }

// Footstep on stone: filtered noise scuff + short pitched thump. Seeded variation per step.
export function footstep() {
  if (!ctx) return;
  const t = ctx.currentTime, n = noiseSrc(false), f = ctx.createBiquadFilter(), g = ctx.createGain();
  f.type = 'lowpass'; f.frequency.value = 600 + stepRnd() * 400;
  env(g, t, 0.003, 0.04, 0.2, 0.08, 0.9);
  n.connect(f); f.connect(g); g.connect(master); n.start(t, stepRnd() * 0.5, 0.2);
  const o = ctx.createOscillator(), og = ctx.createGain();
  o.frequency.setValueAtTime(100 + stepRnd() * 20, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.1);
  env(og, t, 0.002, 0.03, 0.3, 0.07, 0.6); o.connect(og); og.connect(master); o.start(t); o.stop(t + 0.2);
}

// Win chime: three detuned sine partials falling into a soft fifth.
export function chime() {
  if (!ctx) return;
  const t = ctx.currentTime;
  [[523.25, 0], [783.99, 0.08], [1046.5, 0.16]].forEach(([fr, dt]) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(fr * 1.01, t + dt); o.frequency.exponentialRampToValueAtTime(fr, t + dt + 0.3);
    env(g, t + dt, 0.01, 0.2, 0.5, 1.2, 0.25);
    o.connect(g); g.connect(master); o.start(t + dt); o.stop(t + dt + 1.6);
  });
}

// Alert: two rising square chirps when the drone spots you.
export function alert() {
  if (!ctx) return;
  const t = ctx.currentTime;
  [0, 0.11].forEach((dt, i) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square'; o.frequency.setValueAtTime(660 + i * 220, t + dt); o.frequency.exponentialRampToValueAtTime(990 + i * 330, t + dt + 0.08);
    env(g, t + dt, 0.005, 0.03, 0.6, 0.05, 0.18);
    o.connect(g); g.connect(master); o.start(t + dt); o.stop(t + dt + 0.12);
  });
}

// Drone hum: two detuned low oscillators + noise through an LFO-swept lowpass.
// Loops forever; setHum(level, pan, pitch) is called every frame with the
// drone's distance-based loudness, its left/right position relative to the
// player, and a pitch factor (1 = calm, higher while it hunts).
export function setHum(level, pan, pitch = 1) {
  if (!ctx) return;
  if (!hum) {
    const g = ctx.createGain(), p = ctx.createStereoPanner(), lfo = ctx.createOscillator(), lg = ctx.createGain();
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), n = noiseSrc(true), f = ctx.createBiquadFilter();
    o1.type = 'sawtooth'; o1.frequency.value = 55; o2.type = 'square'; o2.frequency.value = 55.7;
    f.type = 'lowpass'; f.frequency.value = 260;
    lfo.frequency.value = 6; lg.gain.value = 50; lfo.connect(lg); lg.connect(f.frequency);
    const ng = ctx.createGain(); ng.gain.value = 0.15; n.connect(ng); ng.connect(f);
    o1.connect(f); o2.connect(f); f.connect(g); g.connect(p); p.connect(master);
    g.gain.value = 0;
    [o1, o2, lfo, n].forEach((x) => x.start());
    hum = { g, p, o1, o2, f };
  }
  const t = ctx.currentTime;
  hum.g.gain.setTargetAtTime(level, t, 0.1);
  hum.p.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.1);
  hum.o1.frequency.setTargetAtTime(55 * pitch, t, 0.3);
  hum.o2.frequency.setTargetAtTime(55.7 * pitch, t, 0.3);
  hum.f.frequency.setTargetAtTime(260 * pitch, t, 0.3);
}
