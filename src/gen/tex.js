// Seeded textures as plain RGBA bytes (no canvas, no WebGL), so they can be
// generated and hashed in Node as well as uploaded with texImage2D.
// RGB is *linear* albedo x 255 (the shader does its own tone map + gamma).
import { fbm, voronoi, hash2 } from './util.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

export const FLOOR_N = 256;    // texels per tile side
export const FLOOR_TILE = 2;   // world units covered by one tile (3 stones per cell)

// Irregular flagstones: Voronoi cells = stones, F2-F1 = mortar joints, fBm grain.
// Tileable (period-wrapped lattice). Alpha holds the mortar mask (255 = stone).
export function floorTex(seed, N = FLOOR_N) {
  const d = new Uint8Array(N * N * 4), P = 6;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x / N) * P, v = (y / N) * P;
    const [f1, f2, id] = voronoi(u, v, seed, P);
    const m = smooth(0.03, 0.12, f2 - f1);                  // 0 in the joint, 1 on the stone
    const grain = 0.7 + 0.6 * fbm(u * 3, v * 3, seed + 3, 4, P * 3);
    const wear = 0.85 + 0.15 * smooth(0, 0.6, f1);          // slightly darker stone centres
    const i = (y * N + x) * 4;
    const rgb = [mix(0.28, 0.40, id), mix(0.25, 0.36, id), mix(0.22, 0.30, id)];
    const mortar = [0.08, 0.07, 0.06];
    for (let c = 0; c < 3; c++) d[i + c] = Math.round(255 * mix(mortar[c], rgb[c] * grain * wear, m));
    d[i + 3] = Math.round(255 * m);
  }
  return d;
}

export const METAL_N = 128;

// Riveted metal panel (brushed fBm, rust patches, seams, 4 rivets). Used by the drone.
export function metalTex(seed, N = METAL_N) {
  const d = new Uint8Array(N * N * 4), h = N / 2;
  const rivetR = [0, 1, 2, 3].map((k) => 3 + hash2(k, 7, seed) * 1.5);
  const rivets = [[10, 10], [N - 10, 10], [10, N - 10], [N - 10, N - 10]];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const brushed = fbm(x * 0.02, y * 0.6, seed, 4);          // stretched -> brushed look
    const rust = smooth(0.6, 0.75, fbm(x / 24, y / 24, seed + 9, 4));
    let r = 0.16 + brushed * 0.22, g = r * 0.97, b = r * 1.06;
    r = mix(r, 0.30, rust); g = mix(g, 0.12, rust); b = mix(b, 0.05, rust);
    const seam = Math.min(x, y, N - 1 - x, N - 1 - y, Math.abs(x - h), Math.abs(y - h));
    const k = seam < 1.5 ? 0.35 : 1;
    let lit = 0;
    rivets.forEach(([rx, ry], j) => { if ((x - rx) ** 2 + (y - ry) ** 2 < rivetR[j] ** 2) lit = 1; });
    const i = (y * N + x) * 4;
    d[i] = Math.round(255 * (lit ? 0.6 : r * k));
    d[i + 1] = Math.round(255 * (lit ? 0.62 : g * k));
    d[i + 2] = Math.round(255 * (lit ? 0.66 : b * k));
    d[i + 3] = 255;
  }
  return d;
}
