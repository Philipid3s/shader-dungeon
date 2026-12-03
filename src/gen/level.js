// Seeded level generator: returns rows of chars in the same format as the
// hand-made map ('#' wall, 'M' moss, 'o' pillar, '.' floor, 'S' start, 'E' exit).
//  1. perfect maze on odd coordinates (iterative backtracker)
//  2. braiding: knock out some walls between corridors, so there are loops
//     (the drone needs them to be escapable)
//  3. rectangular halls with spaced pillars (never adjacent, so halls stay connected)
//  4. moss clusters on walls, start in a corner, exit at the farthest reachable cell
import { mulberry32 } from './util.js';

export function levelSize(n) {
  const cw = 9 + 2 * Math.min(n, 8);          // maze cells across: grows with the level
  return { W: 2 * cw + 1, H: 2 * (cw - 1) + 1 };
}

export function generateLevel(seed, n) {
  const r = mulberry32((seed * 2654435761) ^ (n * 40503) ^ 0x1e7e1);
  const ri = (a, b) => a + Math.floor(r() * (b - a + 1));   // integer in [a, b]
  const { W, H } = levelSize(n);
  const g = Array.from({ length: H }, () => new Array(W).fill('#'));
  const inside = (x, z) => x > 0 && z > 0 && x < W - 1 && z < H - 1;

  // 1) maze
  const stack = [[1, 1]]; g[1][1] = '.';
  const dirs = [[2, 0], [-2, 0], [0, 2], [0, -2]];
  while (stack.length) {
    const [x, z] = stack[stack.length - 1];
    const opts = dirs.map(([dx, dz]) => [x + dx, z + dz, dx, dz]).filter(([nx, nz]) => inside(nx, nz) && g[nz][nx] === '#');
    if (!opts.length) { stack.pop(); continue; }
    const [nx, nz, dx, dz] = opts[Math.floor(r() * opts.length)];
    g[z + dz / 2][x + dx / 2] = '.'; g[nz][nx] = '.';
    stack.push([nx, nz]);
  }

  // 2) braid: remove ~12% of the walls that separate two corridors
  for (let z = 1; z < H - 1; z++) for (let x = 1; x < W - 1; x++) {
    if (g[z][x] !== '#' || (x + z) % 2 === 0) continue;
    const h = g[z][x - 1] === '.' && g[z][x + 1] === '.', v = g[z - 1][x] === '.' && g[z + 1][x] === '.';
    if ((h || v) && r() < 0.12) g[z][x] = '.';
  }

  // 3) halls: odd-aligned rectangles, pillars on a 3-cell lattice inside them
  const halls = [];
  const nHalls = 1 + Math.min(3, Math.floor(n / 2) + 1);
  for (let tries = 0; halls.length < nHalls && tries < 60; tries++) {
    const w = 2 * ri(2, 4) + 1, h = 2 * ri(2, 3) + 1;
    const x0 = 2 * ri(1, (W - w - 1) / 2) - 1, z0 = 2 * ri(1, (H - h - 1) / 2) - 1;
    if (x0 < 3 && z0 < 3) continue;                                   // keep the start corridor
    if (halls.some((o) => x0 < o.x0 + o.w + 2 && o.x0 < x0 + w + 2 && z0 < o.z0 + o.h + 2 && o.z0 < z0 + h + 2)) continue;
    halls.push({ x0, z0, w, h });
    for (let z = z0; z < z0 + h; z++) for (let x = x0; x < x0 + w; x++) g[z][x] = '.';
    for (let z = z0 + 1; z < z0 + h - 1; z += 3) for (let x = x0 + 1; x < x0 + w - 1; x += 3)
      if (x < x0 + w - 1 && z < z0 + h - 1) g[z][x] = 'o';
  }

  // 4) moss: short random walks over walls that touch floor
  const floorNear = (x, z) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => g[z + dz]?.[x + dx] === '.');
  for (let k = 0; k < 6 + n; k++) {
    let x = ri(1, W - 2), z = ri(1, H - 2);
    for (let s = 0; s < 14; s++) {
      if (g[z][x] === '#' && floorNear(x, z)) g[z][x] = 'M';
      x = Math.min(W - 2, Math.max(1, x + ri(-1, 1))); z = Math.min(H - 2, Math.max(1, z + ri(-1, 1)));
    }
  }

  // start top-left; exit = farthest floor cell (BFS over floor, pillars block)
  g[1][1] = 'S';
  const dist = bfs(g, 1, 1);
  let best = [1, 1], bd = 0;
  for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) if (dist[z][x] > bd && g[z][x] === '.') { bd = dist[z][x]; best = [x, z]; }
  g[best[1]][best[0]] = 'E';

  // the drone starts in the hall farthest from the start
  let drone = [W - 2 + 0.5, H - 2 + 0.5], dd = -1;
  for (const o of halls) {
    const cx = o.x0 + (o.w >> 1), cz = o.z0;       // the hall border row never holds pillars
    if (dist[cz][cx] > dd) { dd = dist[cz][cx]; drone = [cx + 0.5, cz + 0.5]; }
  }
  return { rows: g.map((row) => row.join('')), droneStart: drone, halls: halls.length, exitDistance: bd };
}

// Breadth-first distances over walkable cells ('.', 'S', 'E'); -1 = unreachable.
export function bfs(g, sx, sz) {
  const H = g.length, W = g[0].length;
  const d = Array.from({ length: H }, () => new Array(W).fill(-1));
  const q = [[sx, sz]]; d[sz][sx] = 0;
  for (let i = 0; i < q.length; i++) {
    const [x, z] = q[i];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz, c = g[nz]?.[nx];
      if ((c === '.' || c === 'S' || c === 'E') && d[nz][nx] < 0) { d[nz][nx] = d[z][x] + 1; q.push([nx, nz]); }
    }
  }
  return d;
}
