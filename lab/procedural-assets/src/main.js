import { WebGLRenderer, Scene, PerspectiveCamera, Mesh, MeshStandardMaterial, PointLight, AmbientLight, Fog, Color, DoubleSide } from 'three';
import { fnv } from './util.js';
import { metalPanel, rockFloor } from './tex.js';
import { corridor, drone } from './geo.js';
import { startAudio, footstep, laser, ambience, audioState } from './audio.js';

const q = new URLSearchParams(location.search);
const seed = (parseInt(q.get('seed'), 10) || 42) | 0;
const canvas = document.getElementById('c');
const renderer = new WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
const scene = new Scene();
scene.background = new Color(0x05060a);
scene.fog = new Fog(0x05060a, 4, 26);
const cam = new PerspectiveCamera(70, 1, 0.1, 60);
cam.position.set(0, 1.6, 0);
scene.add(new AmbientLight(0x6070a0, 0.8));
const lamp = new PointLight(0xffd9a0, 40, 18, 1.6);
scene.add(lamp);

const metal = metalPanel(seed), rock = rockFloor(seed);
const cor = corridor(seed);
const wallM = new MeshStandardMaterial({ map: metal.tex, roughness: 0.5, metalness: 0.7, side: DoubleSide });
const floorM = new MeshStandardMaterial({ map: rock.tex, roughness: 0.95, side: DoubleSide });
scene.add(new Mesh(cor.wall, wallM), new Mesh(cor.floor, floorM));
const dg = drone(seed);
const dr = new Mesh(dg, new MeshStandardMaterial({ map: metal.tex, color: 0x88aaff, emissive: 0x112244, flatShading: true, side: DoubleSide }));
scene.add(dr);

const hud = document.getElementById('hud');
const sizeTxt = window.__SIZE__ || 'dev build';
let z = 0, x = 0, yaw = 0, stepT = 0, fps = 0, frames = 0, fpsT = performance.now();
const keys = {};
addEventListener('keydown', (e) => {
  startAudio(seed).then(() => ambience(true));
  keys[e.code] = true;
  if (e.code === 'Space') { laser(); e.preventDefault(); }
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('pointerdown', () => startAudio(seed).then(() => ambience(true)));

// Pure scene update/render at time t (seconds); used by the loop and by the determinism check.
function draw(t) {
  dr.position.set(Math.sin(t * 0.4) * 1.2, 1.5 + Math.sin(t * 1.3) * 0.15, -14 + Math.cos(t * 0.3) * 4);
  dr.rotation.y = t * 0.8;
  cam.position.set(x, 1.6, z); cam.rotation.set(0, yaw, 0);
  lamp.position.set(x, 2.6, z - 1);
  renderer.render(scene, cam);
}
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
  const s = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  yaw += ((keys.ArrowLeft ? 1 : 0) - (keys.ArrowRight ? 1 : 0)) * dt * 1.8;
  const sp = 3.5 * dt;
  x += (-Math.sin(yaw) * f + Math.cos(yaw) * s) * sp; z += (-Math.cos(yaw) * f - Math.sin(yaw) * s) * sp;
  x = Math.max(-1.6, Math.min(1.6, x)); z = Math.max(-cor.length + 1, Math.min(0, z));
  if (f || s) { stepT += dt; if (stepT > 0.42) { stepT = 0; footstep(); } } else stepT = 0.3;
  draw(now / 1000);
  frames++;
  if (now - fpsT > 500) { fps = Math.round((frames * 1000) / (now - fpsT)); frames = 0; fpsT = now; }
  hud.textContent = `seed ${seed} | ${fps} FPS | ${sizeTxt} | audio ${audioState()} | WASD/arrows move, Space fire, click/key = sound`;
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
// Test hook: fixed-time render + hashes of every generated asset.
window.__lab = {
  seed,
  hashes: () => ({
    metal: fnv(metal.px), rock: fnv(rock.px),
    corridor: fnv(cor.wall.attributes.position.array), drone: fnv(dg.attributes.position.array),
  }),
  frame: () => { x = 0; z = 0; yaw = 0; draw(1); return canvas.toDataURL('image/png'); },
};
