// Map: one char per cell. Row index = world z, column index = world x.
// '#' brick wall, 'M' mossy wall, 'o' pillar, '.' floor, 'S' start, 'E' exit.
// The same array feeds the shader (as an R8UI texture) and JS collisions.
export const MAP = [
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
export const MW = MAP[0].length, MH = MAP.length;
export const cells = new Uint8Array(MW * MH);
export let start = [1.5, 1.5], exitPos = [1.5, 1.5];
for (let z = 0; z < MH; z++) for (let x = 0; x < MW; x++) {
  const ch = MAP[z][x];
  cells[z * MW + x] = CODES[ch] ?? 1;
  if (ch === 'S') start = [x + 0.5, z + 0.5];
  if (ch === 'E') exitPos = [x + 0.5, z + 0.5];
}
export const cellAt = (x, z) => (x < 0 || z < 0 || x >= MW || z >= MH) ? 1 : cells[z * MW + x];

// The drone patrols the free row z = 13.5 through the pillar hall (x 9.5 .. 18.5).
export const DRONE_PATH = { z: 13.5, x0: 9.6, x1: 18.4, y: 0.68 };
