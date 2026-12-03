import { BufferGeometry, BufferAttribute } from 'three';
import { mulberry32 } from './util.js';
function build(pos, uv, idx) {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
// Modular corridor: a square cross-section ring (w x h) extruded along -Z in
// `n` segments of length `len`. Ribs (inset rings) every 2nd segment come from seeded depth.
// Faces point inward (viewed from inside). Returns {wall, floor} geometries.
export function corridor(seed, n = 10, len = 4, w = 4, h = 3) {
  const r = mulberry32(seed ^ 0xc0ffee);
  const hw = w / 2;
  // ring: floor-left, floor-right, ceil-right, ceil-left (closed loop); wall quads exclude floor
  const ring = [[-hw, 0], [hw, 0], [hw, h], [-hw, h]];
  const pos = [], uv = [], idx = [], fp = [], fu = [], fi = [];
  for (let s = 0; s < n; s++) {
    const z0 = -s * len, z1 = z0 - len;
    const rib = s % 2 === 1 ? 0.15 + r() * 0.2 : 0; // seeded rib depth
    // walls: right, top, left (edges 1->2, 2->3, 3->0)
    for (let e = 1; e <= 3; e++) {
      const a = ring[e], b = ring[(e + 1) % 4];
      const base = pos.length / 3;
      const inx = e === 1 ? -rib : e === 3 ? rib : 0, iny = e === 2 ? -rib : 0;
      for (const [p, z] of [[a, z0], [b, z0], [b, z1], [a, z1]]) {
        pos.push(p[0] + inx, p[1] + iny, z);
      }
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
    const fb = fp.length / 3;
    fp.push(-hw, 0, z0, hw, 0, z0, hw, 0, z1, -hw, 0, z1);
    fu.push(0, 0, w / 2, 0, w / 2, len / 2, 0, len / 2);
    fi.push(fb, fb + 1, fb + 2, fb, fb + 2, fb + 3);
  }
  return { wall: build(pos, uv, idx), floor: build(fp, fu, fi), length: n * len };
}
// Low-poly drone: faceted body (jittered octahedron-ish) + 4 arms. Seeded jitter/size.
export function drone(seed) {
  const r = mulberry32(seed ^ 0xd20e);
  const pos = [], uv = [], idx = [];
  const quad = (a, b, c) => {
    const base = pos.length / 3;
    for (const p of [a, b, c]) { pos.push(...p); }
    uv.push(0, 0, 1, 0, 0.5, 1);
    idx.push(base, base + 1, base + 2);
  };
  const R = 0.35 + r() * 0.15, Ry = 0.2 + r() * 0.1;
  const j = () => 1 + (r() - 0.5) * 0.35;
  const top = [0, Ry * j(), 0], bot = [0, -Ry * j(), 0];
  const ring = [];
  const k = 6;
  for (let i = 0; i < k; i++) {
    const a = (i / k) * Math.PI * 2, rr = R * j();
    ring.push([Math.cos(a) * rr, (r() - 0.5) * 0.06, Math.sin(a) * rr]);
  }
  for (let i = 0; i < k; i++) {
    const a = ring[i], b = ring[(i + 1) % k];
    quad(top, b, a); quad(bot, a, b);
  }
  // 4 arms (flat blades) at seeded length
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4, L = 0.55 + r() * 0.25;
    const c = Math.cos(a), s = Math.sin(a), px = -s * 0.05, pz = c * 0.05;
    const p0 = [c * R * 0.8 + px, 0, s * R * 0.8 + pz], p1 = [c * R * 0.8 - px, 0, s * R * 0.8 - pz];
    const tip = [c * (R + L), 0.04, s * (R + L)];
    quad(p0, p1, tip); quad(p1, p0, tip);
  }
  return build(pos, uv, idx);
}
