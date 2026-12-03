// Generative soundtrack, seeded: no audio files, no fixed score.
//  - pad: slow triads following a random walk over a minor-mode progression
//  - bells: sparse chord tones through a feedback echo
//  - tension: an 8th-note saw bass that fades in with `danger` (drone hunting)
//    while the tempo rises and the pad filter opens
// A look-ahead scheduler (setInterval + AudioContext time) keeps timing tight.
import { mulberry32 } from './util.js';
import { audioGraph, env } from './audio.js';

const MODES = [[0, 2, 3, 5, 7, 8, 10], [0, 2, 3, 5, 7, 9, 10], [0, 1, 3, 5, 7, 8, 10]]; // aeolian, dorian, phrygian
const NEXT = { 0: [5, 3, 6, 4], 5: [2, 6, 0], 2: [6, 5, 3], 6: [0, 2], 3: [0, 4, 6], 4: [0, 5] }; // chord degree walk
const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

let m = null;

export function startMusic(seed) {
  const g = audioGraph();
  if (!g || m) return;
  const { ctx, master } = g, r = mulberry32(seed ^ 0x305);
  const bus = ctx.createGain(); bus.gain.value = 0.8; bus.connect(master);
  const padF = ctx.createBiquadFilter(); padF.type = 'lowpass'; padF.frequency.value = 700; padF.connect(bus);
  const echo = ctx.createDelay(1), fb = ctx.createGain(), echoOut = ctx.createGain();
  echo.delayTime.value = 0.43; fb.gain.value = 0.38; echoOut.gain.value = 0.7;
  echo.connect(fb); fb.connect(echo); echo.connect(echoOut); echoOut.connect(bus);
  m = {
    ctx, bus, padF, echo, r, mode: MODES[Math.floor(r() * MODES.length)], root: 45 + Math.floor(r() * 7),
    next: ctx.currentTime + 0.2, beat: 0, deg: 0, danger: 0, on: true,
  };
  m.timer = setInterval(schedule, 100);
}

// danger 0..1: 0 calm, 1 the drone is hunting you.
export function setDanger(v) { if (m) m.danger = Math.max(0, Math.min(1, v)); }
export function toggleMusic() {
  if (!m) return true;
  m.on = !m.on;
  m.bus.gain.setTargetAtTime(m.on ? 0.8 : 0, m.ctx.currentTime, 0.3);
  return m.on;
}
export const musicOn = () => (m ? m.on : true);

// MIDI note of scale degree `d` (may exceed 7) in octave `o` above the root.
const note = (d, o) => m.root + 12 * (o + Math.floor(d / 7)) + m.mode[((d % 7) + 7) % 7];

function voice(type, f, t, dur, peak, dest, a = 0.01, rel = 0.3, detune = 0) {
  const o = m.ctx.createOscillator(), g = m.ctx.createGain();
  o.type = type; o.frequency.value = f; o.detune.value = detune;
  env(g, t, a, 0.05, 0.85, rel, peak);
  g.gain.setValueAtTime(peak * 0.85, t + Math.max(a + 0.05, dur));   // hold until the release
  g.gain.linearRampToValueAtTime(0, t + Math.max(a + 0.05, dur) + rel);
  o.connect(g); g.connect(dest); o.start(t); o.stop(t + Math.max(a + 0.05, dur) + rel + 0.05);
}

function schedule() {
  if (!m || m.ctx.state !== 'running') return;
  const beatLen = 60 / (66 + 54 * m.danger) / 2;                     // 8th notes, faster when hunted
  m.padF.frequency.setTargetAtTime(700 + 1500 * m.danger, m.ctx.currentTime, 0.5);
  while (m.next < m.ctx.currentTime + 0.35) {
    const t = m.next, b = m.beat;
    if (b % 16 === 0) {                                               // new chord every 2 bars
      if (b) { const opts = NEXT[m.deg]; m.deg = opts[Math.floor(m.r() * opts.length)]; }
      const dur = beatLen * 16;
      voice('sine', hz(note(m.deg, -1)), t, dur, 0.3, m.padF, 1.5, 1.8);
      for (const k of [0, 2, 4]) for (const det of [-4, 4])            // detuned triangle pair per chord tone
        voice('triangle', hz(note(m.deg + k, 1)), t, dur, 0.08, m.padF, 2.2, 2.2, det);
    }
    if (m.r() < 0.11 - 0.06 * m.danger && b % 2 === 0) {            // sparse bells, through the echo
      const k = [0, 2, 4, 7][Math.floor(m.r() * 4)];
      voice('sine', hz(note(m.deg + k, 2 + (m.r() < 0.3 ? 1 : 0))), t, 0.05, 0.16, m.echo, 0.005, 1.2);
    }
    if (m.danger > 0.05) {                                            // tension ostinato
      const f = m.ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 6;
      f.frequency.setValueAtTime(1400, t); f.frequency.exponentialRampToValueAtTime(180, t + beatLen * 0.9);
      f.connect(m.bus);
      const step = [0, 0, 7, 0, 0, 5, 0, 3][b % 8];
      voice('sawtooth', hz(m.root - 12 + m.mode[m.deg % 7] + step), t, beatLen * 0.5, 0.3 * m.danger, f, 0.005, 0.08);
    }
    m.beat++; m.next += beatLen;
  }
}
