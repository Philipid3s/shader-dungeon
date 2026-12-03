// Levels. Rows of chars, one per cell. Row index = world z, column index = world x.
// '#' brick wall, 'M' mossy wall, 'o' pillar, '.' floor, 'S' start, 'E' exit.
// The same grid feeds the shader (as an R8UI texture), the baked SDF, JS
// collisions and the drone's path finding.
import { generateLevel } from './gen/level.js';

// Level 0: the hand-made map.
const CLASSIC = [
  '########################',
  '#S...#.......M.........#',
  '#.##.#.#####.M.#######.#',
  '#.#..........M.#.....#.#',
  '#.#.####.###MM.#.o.o.#.#',
  '#...#..#...#...#.....#.#',
  '###.#..###.#.###.o.o.#.#',
  '#...#......#.........#.#',
  '#.#####.####.#########.#',
  '#.....#.#..............#',
  '#####.#.#.##########.###',
  '#.....#...#........#...#',
  '#.#####.###.o..o..o#.#.#',
  '#.......#..........#.#.#',
  '#.#####.#.o..o..o..#.#.#',
  '#.#...#.#..........#.#.#',
  '#.#.#.#.#####.######.#.#',
  '#...#.#.......#......#.#',
  '#.###.#######.#.######.#',
  '#.#.......M...#......#.#',
  '#.#.#####.M.#.######.#.#',
  '#...#.....M.#........#E#',
  '########################'];

const CODES = { '.': 0, 'S': 0, '#': 1, 'M': 2, 'o': 3, 'E': 4 };

// Level n: 0 = classic, n >= 1 = generated from (seed, n).
export function loadLevelData(seed, n) {
  if (n <= 0) return buildLevel(0, CLASSIC, [14.5, 13.5]);
  const g = generateLevel(seed, n);
  return buildLevel(n, g.rows, g.droneStart);
}

function buildLevel(n, rows, droneStart) {
  const MW = rows[0].length, MH = rows.length, cells = new Uint8Array(MW * MH);
  let start = [1.5, 1.5], exit = [1.5, 1.5];
  for (let z = 0; z < MH; z++) for (let x = 0; x < MW; x++) {
    const ch = rows[z][x];
    cells[z * MW + x] = CODES[ch] ?? 1;
    if (ch === 'S') start = [x + 0.5, z + 0.5];
    if (ch === 'E') exit = [x + 0.5, z + 0.5];
  }
  const cellAt = (x, z) => (x < 0 || z < 0 || x >= MW || z >= MH) ? 1 : cells[z * MW + x];
  const walkable = (x, z) => { const k = cellAt(x, z); return k === 0 || k === 4; };
  // Start facing the open side of the start cell.
  const yaw = [[1, 0, Math.PI / 2], [0, 1, 0], [-1, 0, -Math.PI / 2], [0, -1, Math.PI]]
    .find(([dx, dz]) => walkable(Math.floor(start[0]) + dx, Math.floor(start[1]) + dz))?.[2] ?? Math.PI / 2;
  return { n, rows, MW, MH, cells, start, startYaw: yaw, exit, droneStart, cellAt, walkable };
}

// Shortest path over walkable cells (4-neighbour BFS). Returns cell centres
// from the cell after `from` up to `to`, or [] if unreachable / same cell.
export function findPath(L, fx, fz, tx, tz) {
  fx = Math.floor(fx); fz = Math.floor(fz); tx = Math.floor(tx); tz = Math.floor(tz);
  if (!L.walkable(tx, tz) || (fx === tx && fz === tz)) return [];
  const prev = new Int32Array(L.MW * L.MH).fill(-1), q = [fz * L.MW + fx];
  prev[q[0]] = q[0];
  for (let i = 0; i < q.length; i++) {
    const c = q[i], x = c % L.MW, z = (c / L.MW) | 0;
    if (x === tx && z === tz) break;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz, ni = nz * L.MW + nx;
      if (L.walkable(nx, nz) && prev[ni] < 0) { prev[ni] = c; q.push(ni); }
    }
  }
  const end = tz * L.MW + tx;
  if (prev[end] < 0) return [];
  const path = [];
  for (let c = end; c !== prev[c]; c = prev[c]) path.push([c % L.MW + 0.5, ((c / L.MW) | 0) + 0.5]);
  return path.reverse();
}

// Is the straight segment between two points free of walls and pillars?
// Sampled every 0.1 cells (walls are 1 cell thick, pillars 0.34 wide).
export function lineOfSight(L, x0, z0, x1, z1) {
  const len = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(len / 0.1);
  for (let i = 1; i < n; i++) {
    const x = x0 + ((x1 - x0) * i) / n, z = z0 + ((z1 - z0) * i) / n;
    const cx = Math.floor(x), cz = Math.floor(z), k = L.cellAt(cx, cz);
    if (k === 1 || k === 2) return false;
    if (k === 3 && (x - cx - 0.5) ** 2 + (z - cz - 0.5) ** 2 < 0.17 * 0.17) return false;
  }
  return true;
}
