// The drone: floats at head height and follows grid paths between seeded
// random waypoints (BFS over walkable cells, so it never crosses walls).
import { mulberry32 } from './gen/util.js';
import { findPath } from './map.js';

export const DRONE_Y = 0.68;

export function createDrone(L, seed) {
  return {
    x: L.droneStart[0], z: L.droneStart[1], y: DRONE_Y, path: [], speed: 0.9,
    rnd: mulberry32((seed ^ Math.imul(L.n + 1, 0x9e3779b1)) >>> 0),
  };
}

// Pick a random walkable cell at least `minD` cells away (Manhattan) and path to it.
function wander(d, L, minD = 5) {
  for (let i = 0; i < 60; i++) {
    const x = Math.floor(d.rnd() * L.MW), z = Math.floor(d.rnd() * L.MH);
    if (!L.walkable(x, z) || Math.abs(x - d.x) + Math.abs(z - d.z) < minD) continue;
    const p = findPath(L, d.x, d.z, x, z);
    if (p.length) { d.path = p; return; }
  }
}

export function updateDrone(d, L, dt, t) {
  if (!d.path.length) wander(d, L);
  let step = d.speed * dt;
  while (step > 0 && d.path.length) {
    const [tx, tz] = d.path[0], dx = tx - d.x, dz = tz - d.z, dist = Math.hypot(dx, dz);
    if (dist <= step) { d.x = tx; d.z = tz; d.path.shift(); step -= dist; }
    else { d.x += (dx / dist) * step; d.z += (dz / dist) * step; step = 0; }
  }
  d.y = DRONE_Y + 0.04 * Math.sin(t * 1.3);
}

// Test hook: put the drone somewhere and keep it there until it is updated again.
export function placeDrone(d, x, z) { d.x = x; d.z = z; d.y = DRONE_Y; d.path = []; }
