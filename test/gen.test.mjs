// Unit tests for the seeded generators (pure functions, run in Node: `npm test`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fnv, mulberry32, noise, fbm, voronoi } from '../src/gen/util.js';
import { floorTex, FLOOR_N, metalTex, METAL_N } from '../src/gen/tex.js';
import { drone, DRONE_STRIDE } from '../src/gen/geo.js';

const gens = { floor: floorTex, metal: metalTex, drone };

test('same seed gives identical assets', () => {
  for (const [name, g] of Object.entries(gens)) assert.equal(fnv(g(42)), fnv(g(42)), name);
});

test('different seed changes every asset', () => {
  for (const [name, g] of Object.entries(gens)) assert.notEqual(fnv(g(42)), fnv(g(7)), name);
});

test('seed 0 and negative seeds are valid', () => {
  for (const g of Object.values(gens)) { assert.ok(g(0).length > 0); assert.ok(g(-5).length > 0); }
});

test('mulberry32 is deterministic and in [0,1)', () => {
  const a = mulberry32(1), b = mulberry32(1);
  for (let i = 0; i < 1000; i++) { const v = a(); assert.equal(v, b()); assert.ok(v >= 0 && v < 1); }
});

test('periodic noise, fbm and voronoi tile', () => {
  for (const [x, y] of [[0.3, 1.7], [2.25, 5.5], [4.9, 0.1]]) {
    assert.ok(Math.abs(noise(x, y, 3, 6) - noise(x + 6, y - 6, 3, 6)) < 1e-12);
    assert.ok(Math.abs(fbm(x, y, 3, 4, 6) - fbm(x + 6, y, 3, 4, 6)) < 1e-12);
    assert.deepEqual(voronoi(x, y, 3, 6).map((v) => v.toFixed(9)), voronoi(x, y + 6, 3, 6).map((v) => v.toFixed(9)));
  }
});

test('floor texture tiles without a visible seam', () => {
  const N = FLOOR_N, d = floorTex(42);
  const px = (x, y) => d[(y * N + x) * 4];
  const colDiff = (a, b) => { let s = 0; for (let y = 0; y < N; y++) s += Math.abs(px(a, y) - px(b, y)); return s; };
  const rowDiff = (a, b) => { let s = 0; for (let x = 0; x < N; x++) s += Math.abs(px(x, a) - px(x, b)); return s; };
  // The wrap-around pair must look like any other pair of neighbouring columns/rows.
  let maxCol = 0, maxRow = 0;
  for (let i = 0; i < N - 1; i++) { maxCol = Math.max(maxCol, colDiff(i, i + 1)); maxRow = Math.max(maxRow, rowDiff(i, i + 1)); }
  assert.ok(colDiff(N - 1, 0) <= maxCol, `x seam ${colDiff(N - 1, 0)} > interior max ${maxCol}`);
  assert.ok(rowDiff(N - 1, 0) <= maxRow, `y seam ${rowDiff(N - 1, 0)} > interior max ${maxRow}`);
});

test('textures have the expected size and opaque/mortar alpha', () => {
  const f = floorTex(1), m = metalTex(1);
  assert.equal(f.length, FLOOR_N * FLOOR_N * 4);
  assert.equal(m.length, METAL_N * METAL_N * 4);
  let joints = 0;
  for (let i = 3; i < f.length; i += 4) if (f[i] < 128) joints++;
  const share = joints / (FLOOR_N * FLOOR_N);
  assert.ok(share > 0.03 && share < 0.3, `mortar share ${share}`);
});

test('drone mesh is a finite, bounded triangle soup with unit normals', () => {
  const v = drone(42);
  assert.equal(v.length % (DRONE_STRIDE * 3), 0);
  for (let i = 0; i < v.length; i += DRONE_STRIDE) {
    for (let k = 0; k < DRONE_STRIDE; k++) assert.ok(Number.isFinite(v[i + k]));
    assert.ok(Math.hypot(v[i], v[i + 1], v[i + 2]) < 1.4, 'vertex within radius');
    assert.ok(Math.abs(Math.hypot(v[i + 3], v[i + 4], v[i + 5]) - 1) < 1e-5, 'unit normal');
  }
});
