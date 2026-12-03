// Shader Dungeon: input, collisions, level loading, the two-pass render loop, HUD.
// GLSL lives in shaders.js, seeded assets come from gen/, levels from map.js.
import { loadLevelData } from './map.js';
import { WORLD_VS, WORLD_FS, DRONE_VS, DRONE_FS } from './shaders.js';
import { program, texture } from './gpu.js';
import { createDrone, updateDrone, placeDrone } from './drone.js';
import { mulberry32, fnv } from './gen/util.js';
import { floorTex, FLOOR_N, FLOOR_TILE, metalTex, METAL_N } from './gen/tex.js';
import { drone as droneMesh, DRONE_STRIDE } from './gen/geo.js';
import { bakeSdf } from './sdf.js';
import { createInput } from './input.js';
import { startMusic, setDanger, toggleMusic, musicOn } from './gen/music.js';
import { startAudio, audioState, audioLevel, footstep, chime, alert, setHum } from './gen/audio.js';

// ---------------------------------------------------------------------------
// URL options: ?level=N (0 = hand-made map, default; N >= 1 generated),
// ?seed=N (assets + generated levels, default 42), ?scale=auto|0.1..2,
// ?peaceful=1 (the drone never hunts), ?x=&z=&yaw=&pitch= start pose (screenshots).
// ---------------------------------------------------------------------------
const qs = new URLSearchParams(location.search);
const num = (k, d) => { const v = parseFloat(qs.get(k)); return Number.isFinite(v) ? v : d; };
const seed = Math.trunc(num('seed', 42)) | 0;
const peaceful = qs.has('peaceful') && qs.get('peaceful') !== '0';
const scaleParam = qs.get('scale') || 'auto';
const autoScale = scaleParam === 'auto';
let scale = autoScale ? 0.75 : Math.min(2, Math.max(0.1, num('scale', 1)));

const canvas = document.getElementById('c');
const hud = document.getElementById('hud');
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: true, powerPreference: 'high-performance' });
if (!gl) { hud.textContent = 'WebGL2 is not available in this browser.'; throw new Error('no webgl2'); }

const world = program(gl, WORLD_VS, WORLD_FS);
const bot = program(gl, DRONE_VS, DRONE_FS, ['aPos', 'aNrm', 'aUv', 'aGlow']);
const worldVao = gl.createVertexArray();
const BOTH = [world, bot];
const each = (fn) => { for (const pr of BOTH) { gl.useProgram(pr.p); fn(pr.u); } };

// ---------------------------------------------------------------------------
// Seeded assets (once). Texture units: 0 map, 1 floor, 2 metal, 3 wall SDF.
// ---------------------------------------------------------------------------
const floorPx = floorTex(seed), metalPx = metalTex(seed), droneVerts = droneMesh(seed);
texture(gl, 1, FLOOR_N, FLOOR_N, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, floorPx, true, 2);
texture(gl, 2, METAL_N, METAL_N, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, metalPx, false, 2);

const droneVao = gl.createVertexArray();
gl.bindVertexArray(droneVao);
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
gl.bufferData(gl.ARRAY_BUFFER, droneVerts, gl.STATIC_DRAW);
[[3, 0], [3, 3], [2, 6], [1, 8]].forEach(([size, off], i) => {
  gl.enableVertexAttribArray(i);
  gl.vertexAttribPointer(i, size, gl.FLOAT, false, DRONE_STRIDE * 4, off * 4);
});
const droneCount = droneVerts.length / DRONE_STRIDE;

const seedRnd = mulberry32(seed);
const seedOff = [seedRnd() * 100, seedRnd() * 100];
each((u) => { gl.uniform1i(u.uMap, 0); gl.uniform1i(u.uSdf, 3); });
gl.useProgram(world.p);
gl.uniform1i(world.u.uFloor, 1);
gl.uniform1f(world.u.uFloorTile, FLOOR_TILE);
gl.uniform2f(world.u.uSeedOff, seedOff[0], seedOff[1]);
gl.useProgram(bot.p);
gl.uniform1i(bot.u.uMetal, 2);
gl.uniform1f(bot.u.uScale, 0.34);   // arms reach ~0.44: fits a 1-cell corridor
gl.enable(gl.DEPTH_TEST);

// ---------------------------------------------------------------------------
// Level state (per level): map texture, baked SDF, player, drone.
// ---------------------------------------------------------------------------
const EYE = 0.5, RADIUS = 0.22, PILLAR = 0.17;
const player = { x: 0, z: 0, yaw: 0, pitch: 0, bob: 0, torchLit: true, running: false };
let L, bot1, mapTex, sdfTex, sdfMs = 0;
let runTime = 0;        // seconds of play on this attempt
let torchLevel = 1;     // eases towards 1 (lit) or 0.2 (dimmed)
let danger = 0;         // music tension, eases towards the drone's threat level

function loadLevel(n, pose = {}) {
  L = loadLevelData(seed, n);
  mapTex = texture(gl, 0, L.MW, L.MH, gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE, L.cells, false, 0, mapTex);
  const t = performance.now();
  const sdf = bakeSdf(L.cellAt, L.MW, L.MH, PILLAR);
  sdfTex = texture(gl, 3, sdf.W, sdf.H, gl.R16F, gl.RED, gl.FLOAT, sdf.data, false, 1, sdfTex);
  sdfMs = performance.now() - t;
  each((u) => { gl.uniform2i(u.uMapSize, L.MW, L.MH); gl.uniform3f(u.uExit, L.exit[0], 0, L.exit[1]); });
  Object.assign(player, { x: pose.x ?? L.start[0], z: pose.z ?? L.start[1], yaw: pose.yaw ?? L.startYaw, pitch: pose.pitch ?? 0, bob: 0 });
  bot1 = createDrone(L, seed);
  runTime = 0; player.torchLit = true; player.running = false;
  const url = new URL(location.href);
  if (n) url.searchParams.set('level', n); else url.searchParams.delete('level');
  for (const k of ['x', 'z', 'yaw', 'pitch']) if (pose[k] === undefined) url.searchParams.delete(k);
  try { history.replaceState(null, '', url); } catch (_) { /* file:// in some browsers */ }
}
const q = (k) => (qs.has(k) ? num(k, undefined) : undefined);
loadLevel(Math.max(0, Math.trunc(num('level', 0))), { x: q('x'), z: q('z'), yaw: q('yaw'), pitch: q('pitch') });

function resize() {
  const w = Math.max(16, Math.round(innerWidth * scale));
  const h = Math.max(16, Math.round(innerHeight * scale));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  gl.viewport(0, 0, w, h);
}
addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
let playing = false, won = false, caught = false;
const $ = (id) => document.getElementById(id);
const gate = $('gate'), win = $('win'), winText = $('winText'), caughtBox = $('caught');
const input = createInput(canvas, { onStart: () => startPlay(), isPlaying: () => playing });
function startPlay() {
  gate.classList.add('hidden'); win.classList.add('hidden'); caughtBox.classList.add('hidden');
  if (won) { won = false; loadLevel(L.n + 1); }
  if (caught) { caught = false; loadLevel(L.n); }
  playing = true;
  startAudio(seed).then(() => startMusic(seed)).catch(() => {});
  if (!matchMedia('(pointer: coarse)').matches) {
    try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (_) { /* no pointer lock: arrows still work */ }
  }
}
gate.addEventListener('click', startPlay);
win.addEventListener('click', startPlay);
caughtBox.addEventListener('click', startPlay);
canvas.addEventListener('click', () => { if (playing && document.pointerLockElement !== canvas) startPlay(); });

// Grid collision against the same map: circle vs wall AABB / pillar circle.
function blocked(x, z) {
  for (let cz = Math.floor(z - RADIUS); cz <= Math.floor(z + RADIUS); cz++)
    for (let cx = Math.floor(x - RADIUS); cx <= Math.floor(x + RADIUS); cx++) {
      const k = L.cellAt(cx, cz);
      if (k === 1 || k === 2) {
        const nx = Math.max(cx, Math.min(x, cx + 1)) - x, nz = Math.max(cz, Math.min(z, cz + 1)) - z;
        if (nx * nx + nz * nz < RADIUS * RADIUS) return true;
      } else if (k === 3) {
        const dx = x - cx - 0.5, dz = z - cz - 0.5;
        if (dx * dx + dz * dz < (RADIUS + PILLAR) ** 2) return true;
      }
    }
  return false;
}

let stride = 0; // distance walked since the last footstep
// Best time per (seed, level), kept in localStorage when the browser allows it.
function bestTime(time) {
  const k = `shader-dungeon:best:${seed}:${L.n}`;
  try {
    const prev = parseFloat(localStorage.getItem(k));
    if (!(prev <= time)) localStorage.setItem(k, String(time));
    return Number.isFinite(prev) ? Math.min(prev, time) : time;
  } catch (_) { return time; }
}
function endRun(box) {
  playing = false; input.clear(); player.running = false;
  if (document.exitPointerLock) document.exitPointerLock();
  box.classList.remove('hidden');
}

function update(dt) {
  const cmd = input.poll(dt);    // every frame: a gamepad Start/A can begin play
  player.running = false;
  if (!playing || won) return;
  runTime += dt;
  if (cmd.torch) player.torchLit = !player.torchLit;
  if (cmd.music) toggleMusic();
  player.yaw -= cmd.lookX + cmd.turn * 2.2 * dt;
  player.pitch = Math.max(-1.2, Math.min(1.2, player.pitch - cmd.lookY));
  const { fwd, side } = cmd, len = Math.hypot(fwd, side);
  if (len < 0.05) return;
  player.running = cmd.run;
  const speed = (player.running ? 2.6 : 1.5) * dt / Math.max(1, len);   // analog sticks: partial speed
  const s = Math.sin(player.yaw), c = Math.cos(player.yaw);
  const dx = (s * fwd - c * side) * speed, dz = (c * fwd + s * side) * speed;
  const x0 = player.x, z0 = player.z;
  if (!blocked(player.x + dx, player.z)) player.x += dx;
  if (!blocked(player.x, player.z + dz)) player.z += dz;
  stride += Math.hypot(player.x - x0, player.z - z0);
  if (stride > 0.55) { stride = 0; footstep(); }
  player.bob += dt * 9;
  if (Math.floor(player.x) === Math.floor(L.exit[0]) && Math.floor(player.z) === Math.floor(L.exit[1])) {
    won = true;
    const best = bestTime(runTime);
    winText.textContent = `Level ${L.n} cleared in ${runTime.toFixed(1)} s` +
      (best < runTime ? ` (best ${best.toFixed(1)} s)` : ' (best time!)') + `. Click to enter level ${L.n + 1}.`;
    endRun(win);
    chime();
  }
}

// ---------------------------------------------------------------------------
// Render: pass 1 traces the level and writes depth, pass 2 rasterises the drone.
// ---------------------------------------------------------------------------
function render(t, showDrone = true) {
  const s = Math.sin(player.yaw), c = Math.cos(player.yaw);
  const bob = Math.sin(player.bob) * 0.012;
  // Torch held in the right hand, slightly ahead; stays inside the player radius.
  const flick = (0.82 + 0.1 * Math.sin(t * 11.3) + 0.06 * Math.sin(t * 23.7 + 1.7) + 0.04 * Math.sin(t * 47.1)) * torchLevel;
  const torch = [player.x + s * 0.12 - c * 0.12, EYE - 0.1 + bob * 1.5 + 0.01 * Math.sin(t * 17), player.z + c * 0.12 + s * 0.12];
  each((u) => {
    gl.uniform2f(u.uRes, canvas.width, canvas.height);
    gl.uniform1f(u.uTime, t);
    gl.uniform3f(u.uCam, player.x, EYE + bob, player.z);
    gl.uniform2f(u.uLook, player.yaw, player.pitch);
    gl.uniform3f(u.uTorch, ...torch);
    gl.uniform1f(u.uFlick, flick);
    gl.uniform3f(u.uDrone, bot1.x, bot1.y, bot1.z);
    gl.uniform3f(u.uEye, ...bot1.eye);
  });
  gl.useProgram(world.p);
  gl.bindVertexArray(worldVao);
  gl.depthFunc(gl.ALWAYS);          // every pixel is written, depth included
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  if (showDrone) {
    gl.useProgram(bot.p);
    gl.uniform1f(bot.u.uSpin, t * 0.8);
    gl.bindVertexArray(droneVao);
    gl.depthFunc(gl.LESS);
    gl.drawArrays(gl.TRIANGLES, 0, droneCount);
  }
}

// Drone hum: louder when close, panned to the side it is on.
function hum() {
  const dx = bot1.x - player.x, dz = bot1.z - player.z, d = Math.hypot(dx, dz) || 1;
  const right = (-Math.cos(player.yaw) * dx + Math.sin(player.yaw) * dz) / d;
  const hunting = bot1.mode === 'hunt';
  setHum(playing ? (hunting ? 0.45 : 0.3) / (1 + d * d * 0.12) : 0, right * 0.8, hunting ? 1.5 : bot1.mode === 'search' ? 1.2 : 1);
}

// Optional PWA (offline cache, install): only when served over http(s) and the
// build's sw.js / manifest sit next to index.html. From file:// nothing happens.
if (/^https?:$/.test(location.protocol) && 'serviceWorker' in navigator) {
  fetch('manifest.webmanifest', { method: 'HEAD' }).then((r) => {
    if (!r.ok) return;
    const link = document.createElement('link');
    link.rel = 'manifest'; link.href = 'manifest.webmanifest';
    document.head.appendChild(link);
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }).catch(() => {});
}

// Exact byte size of the built index.html, injected by scripts/build.mjs.
const fileSize = typeof __SIZE__ !== 'undefined' ? __SIZE__ : 'dev build';

let last = performance.now(), acc = 0, frames = 0, fps = 0, ms = 0;
const t0 = last;
let paused = false; // test hook: stop the live loop so a fixed frame stays on screen
function frame(now) {
  if (paused) { last = now; requestAnimationFrame(frame); return; }
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const t = (now - t0) / 1000;
  update(dt);
  torchLevel += ((player.torchLit ? 1 : 0.2) - torchLevel) * Math.min(1, dt * 8);
  const ev = updateDrone(bot1, L, dt, t, player, playing && !peaceful);
  if (ev === 'spotted') alert();
  if (ev === 'caught' && playing) { caught = true; endRun(caughtBox); }
  // Music tension follows the drone: full while hunted, half while it searches.
  danger += ((playing ? { hunt: 1, search: 0.5 }[bot1.mode] || 0 : 0) - danger) * Math.min(1, dt * 1.5);
  setDanger(danger);
  render(t);
  hum();
  frames++; acc += dt;
  if (acc >= 0.5) {
    fps = frames / acc; ms = 1000 * acc / frames; frames = 0; acc = 0;
    if (autoScale) {
      const prev = scale;
      if (fps < 40) scale = Math.max(0.3, scale * 0.85);
      else if (fps > 58) scale = Math.min(1, scale * 1.08);
      if (prev !== scale) resize();
    }
    hud.textContent = `FPS ${fps.toFixed(1)}  ${ms.toFixed(1)} ms\n` +
      `render ${canvas.width}x${canvas.height}  scale ${scale.toFixed(2)}${autoScale ? ' (auto)' : ''}\n` +
      `index.html ${fileSize}  seed ${seed}  audio ${audioState()}\n` +
      `level ${L.n} (${L.MW}x${L.MH})  pos ${player.x.toFixed(2)}, ${player.z.toFixed(2)}
` +
      `time ${runTime.toFixed(1)} s  torch ${player.torchLit ? 'lit' : 'dim'}  drone ${peaceful ? 'peaceful' : bot1.mode}  music ${musicOn() ? 'on' : 'off'}`;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Test hook (used by scripts/smoke.mjs): state, asset hashes, frame sampling.
function readFrame() {
  const w = canvas.width, h = canvas.height, px = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  return px;
}
function stats(px) {
  let sum = 0, sum2 = 0, n = 0;
  for (let i = 0; i < px.length; i += 16) { const l = (px[i] + px[i + 1] + px[i + 2]) / 3; sum += l; sum2 += l * l; n++; }
  const mean = sum / n;
  return { mean, std: Math.sqrt(Math.max(0, sum2 / n - mean * mean)), w: canvas.width, h: canvas.height };
}
window.dungeon = {
  player, seed, blocked,
  get level() { return { n: L.n, w: L.MW, h: L.MH, start: L.start, exit: L.exit, rows: L.rows }; },
  get drone() { return { x: bot1.x, y: bot1.y, z: bot1.z, mode: bot1.mode }; },
  get state() { return { playing, won, caught, runTime, danger }; },
  get sdfMs() { return sdfMs; },
  loadLevel, placeDrone: (x, z) => placeDrone(bot1, x, z), pause(v) { paused = v; },
  get fps() { return fps; }, get scale() { return scale; }, get fileSize() { return fileSize; }, get audio() { return audioState(); }, audioLevel,
  hashes: () => ({ floor: fnv(floorPx), metal: fnv(metalPx), drone: fnv(droneVerts) }),
  sample() { render((performance.now() - t0) / 1000); return stats(readFrame()); },
  // Fixed-time render (no bob) for determinism / visibility checks.
  frame(t, showDrone = true) {
    const b = player.bob; player.bob = 0;
    render(t, showDrone); player.bob = b;
    const px = readFrame();
    return { hash: fnv(px), ...stats(px) };
  },
};
