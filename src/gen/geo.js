// Seeded low-poly drone as a flat-shaded triangle soup (plain Float32Array,
// no three.js). Interleaved layout per vertex: position xyz, normal xyz, uv, glow.
import { mulberry32 } from './util.js';

export const DRONE_STRIDE = 9; // floats per vertex

export function drone(seed) {
  const r = mulberry32(seed ^ 0xd20e);
  const out = [];
  const tri = (a, b, c, glow = [0, 0, 0]) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    [a, b, c].forEach((p, k) => out.push(p[0], p[1], p[2], n[0] / l, n[1] / l, n[2] / l, [0, 1, 0.5][k], [0, 0, 1][k], glow[k]));
  };
  // Faceted body: jittered double pyramid over a 6-gon. Seeded size and jitter.
  const R = 0.35 + r() * 0.15, Ry = 0.2 + r() * 0.1;
  const j = () => 1 + (r() - 0.5) * 0.35;
  const top = [0, Ry * j(), 0], bot = [0, -Ry * j(), 0];
  const ring = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, rr = R * j();
    ring.push([Math.cos(a) * rr, (r() - 0.5) * 0.06, Math.sin(a) * rr]);
  }
  for (let i = 0; i < 6; i++) {
    const a = ring[i], b = ring[(i + 1) % 6];
    tri(top, b, a);
    tri(bot, a, b, [1, 0, 0]); // underside glows from the bottom tip (the "eye")
  }
  // 4 arms (flat blades, both sides) at seeded length
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4, L = 0.55 + r() * 0.25;
    const c = Math.cos(a), s = Math.sin(a), px = -s * 0.05, pz = c * 0.05;
    const p0 = [c * R * 0.8 + px, 0, s * R * 0.8 + pz], p1 = [c * R * 0.8 - px, 0, s * R * 0.8 - pz];
    const tip = [c * (R + L), 0.04, s * (R + L)];
    tri(p0, p1, tip); tri(p1, p0, tip);
  }
  return new Float32Array(out);
}
