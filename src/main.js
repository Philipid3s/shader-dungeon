// Shader Dungeon: input, collisions, WebGL2 setup and the frame loop.
// Rendering lives in shaders.js; seeded assets come from gen/.
import { MW, MH, cells, start, exitPos, cellAt, DRONE_PATH } from './map.js';
import { WORLD_VS, WORLD_FS, DRONE_VS, DRONE_FS } from './shaders.js';
import { mulberry32, fnv } from './gen/util.js';
import { floorTex, FLOOR_N, FLOOR_TILE, metalTex, METAL_N } from './gen/tex.js';
import { drone, DRONE_STRIDE } from './gen/geo.js';
import { bakeSdf } from './sdf.js';
import { startAudio, audioState, footstep, chime, setHum } from './gen/audio.js';

// ---------------------------------------------------------------------------
// URL options: ?seed=N (assets, default 42), ?scale=auto|0.1..2,
// ?x=&z=&yaw=&pitch= start pose (handy for screenshots).
// ---------------------------------------------------------------------------
const qs = new URLSearchParams(location.search);
const num = (k, d) => { const v = parseFloat(qs.get(k)); return Number.isFinite(v) ? v : d; };
const seed = Math.trunc(num('seed', 42)) | 0;
const scaleParam = qs.get('scale') || 'auto';
const autoScale = scaleParam === 'auto';
let scale = autoScale ? 0.75 : Math.min(2, Math.max(0.1, num('scale', 1)));

const canvas = document.getElementById('c');
const hud = document.getElementById('hud');
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: true, powerPreference: 'high-performance' });
if (!gl) { hud.textContent = 'WebGL2 is not available in this browser.'; throw new Error('no webgl2'); }

// ---------------------------------------------------------------------------
// Programs
// ---------------------------------------------------------------------------
function compile(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
function program(vs, fs, attribs = []) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
  attribs.forEach((a, i) => gl.bindAttribLocation(p, i, a));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS), u = {};
  for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
  return { p, u };
}
const world = program(WORLD_VS, WORLD_FS);
const bot = program(DRONE_VS, DRONE_FS, ['aPos', 'aNrm', 'aUv', 'aGlow']);
const worldVao = gl.createVertexArray();

// ---------------------------------------------------------------------------
// Seeded assets -> GPU
// ---------------------------------------------------------------------------
// filter: 0 nearest, 1 linear, 2 trilinear with mipmaps
function texture(unit, w, h, internal, format, type, data, repeat, filter) {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
  const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  if (filter === 2) gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, [gl.NEAREST, gl.LINEAR, gl.LINEAR_MIPMAP_LINEAR][filter]);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter ? gl.LINEAR : gl.NEAREST);
}
// unit 0: map (integer texture, texelFetch), 1: floor, 2: metal, 3: baked wall SDF
texture(0, MW, MH, gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE, cells, false, 0);
const floorPx = floorTex(seed), metalPx = metalTex(seed), droneVerts = drone(seed);
texture(1, FLOOR_N, FLOOR_N, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, floorPx, true, 2);
texture(2, METAL_N, METAL_N, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, metalPx, false, 2);
const tSdf = performance.now();
const sdf = bakeSdf(cellAt, MW, MH, 0.17);
texture(3, sdf.W, sdf.H, gl.R16F, gl.RED, gl.FLOAT, sdf.data, false, 1);
const sdfMs = performance.now() - tSdf;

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
for (const { p, u } of [world, bot]) {
  gl.useProgram(p);
  gl.uniform1i(u.uMap, 0);
  gl.uniform1i(u.uSdf, 3);
  gl.uniform2i(u.uMapSize, MW, MH);
  gl.uniform3f(u.uExit, exitPos[0], 0, exitPos[1]);
}
gl.useProgram(world.p);
gl.uniform1i(world.u.uFloor, 1);
gl.uniform1f(world.u.uFloorTile, FLOOR_TILE);
gl.uniform2f(world.u.uSeedOff, seedOff[0], seedOff[1]);
gl.useProgram(bot.p);
gl.uniform1i(bot.u.uMetal, 2);
gl.uniform1f(bot.u.uScale, 0.4);
gl.enable(gl.DEPTH_TEST);

const player = { x: num('x', start[0]), z: num('z', start[1]), yaw: num('yaw', Math.PI / 2), pitch: num('pitch', 0), bob: 0 };
const EYE = 0.5, RADIUS = 0.22, PILLAR = 0.17;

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
const keys = new Set();
let playing = false, won = false;
const gate = document.getElementById('gate'), win = document.getElementById('win');
addEventListener('keydown', (e) => { keys.add(e.code); if (e.code.startsWith('Arrow')) e.preventDefault(); });
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
function startPlay() {
  gate.classList.add('hidden'); win.classList.add('hidden');
  if (won) { won = false; player.x = start[0]; player.z = start[1]; player.yaw = Math.PI / 2; }
  playing = true;
  startAudio(seed).catch(() => {});
  try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (_) { /* no pointer lock: arrows still work */ }
}
gate.addEventListener('click', startPlay);
win.addEventListener('click', startPlay);
canvas.addEventListener('click', () => { if (playing && document.pointerLockElement !== canvas) startPlay(); });
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  player.yaw -= e.movementX * 0.0025;
  player.pitch = Math.max(-1.2, Math.min(1.2, player.pitch - e.movementY * 0.0025));
});

// Grid collision against the same map: circle vs wall AABB / pillar circle.
function blocked(x, z) {
  for (let cz = Math.floor(z - RADIUS); cz <= Math.floor(z + RADIUS); cz++)
    for (let cx = Math.floor(x - RADIUS); cx <= Math.floor(x + RADIUS); cx++) {
      const k = cellAt(cx, cz);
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
function update(dt) {
  if (!playing || won) return;
  const turn = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
  player.yaw -= turn * 2.2 * dt;
  const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const side = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  const len = Math.hypot(fwd, side);
  if (!len) return;
  const speed = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2.6 : 1.5) * dt / len;
  const s = Math.sin(player.yaw), c = Math.cos(player.yaw);
  const dx = (s * fwd - c * side) * speed, dz = (c * fwd + s * side) * speed;
  const x0 = player.x, z0 = player.z;
  if (!blocked(player.x + dx, player.z)) player.x += dx;
  if (!blocked(player.x, player.z + dz)) player.z += dz;
  stride += Math.hypot(player.x - x0, player.z - z0);
  if (stride > 0.55) { stride = 0; footstep(); }
  player.bob += dt * 9;
  if (Math.floor(player.x) === Math.floor(exitPos[0]) && Math.floor(player.z) === Math.floor(exitPos[1])) {
    won = true; playing = false; keys.clear();
    if (document.exitPointerLock) document.exitPointerLock();
    win.classList.remove('hidden');
    chime();
  }
}

// ---------------------------------------------------------------------------
// Render: pass 1 traces the level and writes depth, pass 2 rasterises the drone.
// ---------------------------------------------------------------------------
function dronePos(t) {
  const { z, x0, x1, y } = DRONE_PATH, mid = (x0 + x1) / 2, half = (x1 - x0) / 2;
  return [mid + half * Math.sin(t * 0.3), y + 0.04 * Math.sin(t * 1.3), z + 0.06 * Math.sin(t * 0.9)];
}

function render(t, showDrone = true) {
  const s = Math.sin(player.yaw), c = Math.cos(player.yaw);
  const bob = Math.sin(player.bob) * 0.012;
  // Torch held in the right hand, slightly ahead; stays inside the player radius.
  const flick = 0.82 + 0.1 * Math.sin(t * 11.3) + 0.06 * Math.sin(t * 23.7 + 1.7) + 0.04 * Math.sin(t * 47.1);
  const torch = [player.x + s * 0.12 - c * 0.12, EYE - 0.1 + bob * 1.5 + 0.01 * Math.sin(t * 17), player.z + c * 0.12 + s * 0.12];
  const dp = dronePos(t);
  for (const { p, u } of [world, bot]) {
    gl.useProgram(p);
    gl.uniform2f(u.uRes, canvas.width, canvas.height);
    gl.uniform1f(u.uTime, t);
    gl.uniform3f(u.uCam, player.x, EYE + bob, player.z);
    gl.uniform2f(u.uLook, player.yaw, player.pitch);
    gl.uniform3f(u.uTorch, ...torch);
    gl.uniform1f(u.uFlick, flick);
    gl.uniform3f(u.uDrone, ...dp);
  }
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
  return dp;
}

// Drone hum: louder when close, panned to the side it is on.
function hum(dp) {
  const dx = dp[0] - player.x, dz = dp[2] - player.z, d = Math.hypot(dx, dz) || 1;
  const right = (-Math.cos(player.yaw) * dx + Math.sin(player.yaw) * dz) / d;
  setHum(playing ? 0.3 / (1 + d * d * 0.12) : 0, right * 0.8);
}

// Exact byte size of the built index.html, injected by scripts/build.mjs.
const fileSize = typeof __SIZE__ !== 'undefined' ? __SIZE__ : 'dev build';

let last = performance.now(), acc = 0, frames = 0, fps = 0, ms = 0;
const t0 = last;
let paused = false; // test hook: stop the live loop so a fixed frame stays on screen
function frame(now) {
  if (paused) { last = now; requestAnimationFrame(frame); return; }
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  update(dt);
  hum(render((now - t0) / 1000));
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
      `index.html ${fileSize}  seed ${seed}  audio ${audioState()}\npos ${player.x.toFixed(2)}, ${player.z.toFixed(2)}`;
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
  player, seed, blocked, dronePos, sdfMs, pause(v) { paused = v; },
  get fps() { return fps; }, get scale() { return scale; }, get fileSize() { return fileSize; }, get audio() { return audioState(); },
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
