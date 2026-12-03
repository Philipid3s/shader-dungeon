// Seeded PRNG + noise utilities. Pure functions, no Math.random, no DOM:
// the same seed always gives the same numbers (checked by test/gen.test.mjs).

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

// Wrap a lattice coordinate into [0, period) so noise tiles; period 0 = no wrap.
const wrap = (i, p) => (p ? ((i % p) + p) % p : i);
const sm = (t) => t * t * (3 - 2 * t);

// Value noise in [0,1). With period P the noise repeats every P units.
export function noise(x, y, s, P = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = sm(x - xi), fy = sm(y - yi);
  const x0 = wrap(xi, P), x1 = wrap(xi + 1, P), y0 = wrap(yi, P), y1 = wrap(yi + 1, P);
  const a = hash2(x0, y0, s), b = hash2(x1, y0, s), c = hash2(x0, y1, s), d = hash2(x1, y1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

// Fractal Brownian motion in [0,1). Each octave doubles the period, so it tiles too.
export function fbm(x, y, s, oct = 5, P = 0) {
  let v = 0, amp = 0.5, n = 0;
  for (let i = 0; i < oct; i++) {
    v += amp * noise(x, y, s + i * 101, P);
    n += amp; amp *= 0.5; x *= 2; y *= 2; P *= 2;
  }
  return v / n;
}

// Voronoi (Worley), cell size 1: returns [F1, F2, id of the nearest cell in [0,1)].
export function voronoi(x, y, s, P = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let f1 = 9, f2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j, wx = wrap(cx, P), wy = wrap(cy, P);
    const dx = cx + 0.1 + 0.8 * hash2(wx, wy, s) - x, dy = cy + 0.1 + 0.8 * hash2(wx, wy, s + 7) - y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < f1) { f2 = f1; f1 = d; id = hash2(wx, wy, s + 13); } else if (d < f2) f2 = d;
  }
  return [f1, f2, id];
}

// FNV-1a over a typed array (used for determinism checks)
export function fnv(arr) {
  let h = 2166136261;
  const u = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 16777619);
  return (h >>> 0).toString(16);
}
