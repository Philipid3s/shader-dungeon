// Seeded PRNG + noise utilities (all deterministic, no Math.random).
export function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Integer lattice hash -> [0,1)
export function hash2(x, y, s) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const sm = (t) => t * t * (3 - 2 * t);
// Value noise in [0,1)
export function noise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = sm(x - xi), fy = sm(y - yi);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
// Fractal Brownian motion in [0,1)
export function fbm(x, y, s, oct = 5) {
  let v = 0, amp = 0.5, n = 0;
  for (let i = 0; i < oct; i++) {
    v += amp * noise(x, y, s + i * 101);
    n += amp; amp *= 0.5; x *= 2; y *= 2;
  }
  return v / n;
}
// Voronoi (Worley): returns [F1, F2] distances, cell size 1
export function voronoi(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let f1 = 9, f2 = 9;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j;
    const dx = cx + hash2(cx, cy, s) - x, dy = cy + hash2(cx, cy, s + 7) - y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
  }
  return [f1, f2];
}
// FNV-1a over a typed array (used for determinism checks)
export function fnv(arr) {
  let h = 2166136261;
  const u = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 16777619);
  return (h >>> 0).toString(16);
}
