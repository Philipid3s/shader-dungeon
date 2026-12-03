// Unit tests for the level generator and path finding (`npm test`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel, levelSize, bfs } from '../src/gen/level.js';
import { loadLevelData, findPath } from '../src/map.js';

const LEVELS = [1, 2, 3, 5, 8, 12];
const SEEDS = [42, 7, 0, -3, 123456];

test('same (seed, level) gives the same map; different ones differ', () => {
  assert.deepEqual(generateLevel(42, 3).rows, generateLevel(42, 3).rows);
  assert.notDeepEqual(generateLevel(42, 3).rows, generateLevel(7, 3).rows);
  assert.notDeepEqual(generateLevel(42, 3).rows, generateLevel(42, 4).rows);
});

test('levels grow, then cap', () => {
  assert.ok(levelSize(2).W > levelSize(1).W);
  assert.deepEqual(levelSize(8), levelSize(20));
});

for (const seed of SEEDS) for (const n of LEVELS) {
  test(`seed ${seed} level ${n}: closed border, one start, one exit, exit reachable`, () => {
    const { rows, droneStart } = generateLevel(seed, n);
    const { W, H } = levelSize(n);
    assert.equal(rows.length, H);
    rows.forEach((r) => assert.equal(r.length, W));
    for (let x = 0; x < W; x++) { assert.match(rows[0][x], /[#M]/); assert.match(rows[H - 1][x], /[#M]/); }
    for (let z = 0; z < H; z++) { assert.match(rows[z][0], /[#M]/); assert.match(rows[z][W - 1], /[#M]/); }
    const all = rows.join('');
    assert.equal(all.split('S').length - 1, 1);
    assert.equal(all.split('E').length - 1, 1);
    const g = rows.map((r) => r.split(''));
    const d = bfs(g, 1, 1);
    const ez = rows.findIndex((r) => r.includes('E')), ex = rows[ez].indexOf('E');
    assert.ok(d[ez][ex] > 10, 'exit reachable and not next to the start');
    // every floor cell is reachable (pillars never cut a hall in two)
    for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) if (rows[z][x] === '.') assert.ok(d[z][x] >= 0, `floor ${x},${z} unreachable`);
    // the drone starts on a walkable cell
    assert.equal(rows[Math.floor(droneStart[1])][Math.floor(droneStart[0])], '.');
  });
}

test('pillars are never adjacent to walls or other pillars (always walk-around space)', () => {
  for (const seed of SEEDS) for (const n of LEVELS) {
    const { rows } = generateLevel(seed, n);
    rows.forEach((r, z) => [...r].forEach((c, x) => {
      if (c !== 'o') return;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) assert.match(rows[z + dz][x + dx], /[.SE]/, `pillar ${x},${z} seed ${seed} level ${n}`);
    }));
  }
});

test('findPath follows walkable cells to the target', () => {
  const L = loadLevelData(42, 0);
  const p = findPath(L, 1.5, 1.5, L.exit[0], L.exit[1]);
  assert.ok(p.length > 20);
  assert.deepEqual(p[p.length - 1], L.exit);
  let [px, pz] = [1.5, 1.5];
  for (const [x, z] of p) {
    assert.equal(Math.abs(x - px) + Math.abs(z - pz), 1, 'one step at a time');
    assert.ok(L.walkable(Math.floor(x), Math.floor(z)));
    [px, pz] = [x, z];
  }
  assert.deepEqual(findPath(L, 1.5, 1.5, 0.5, 0.5), [], 'wall target');
});
