// The drone: floats at head height and moves along BFS grid paths, so it never
// crosses walls. A small state machine makes it a hunter:
//   patrol  wander between seeded random waypoints
//   hunt    it saw you (line of sight within a range set by your torch) or heard
//           you run nearby: re-path to you twice a second, faster than walking
//   search  lost you for a moment: fly to where you were last seen, then patrol
// Touching the player (within CATCH) is reported as 'caught'.
import { mulberry32 } from './gen/util.js';
import { findPath, lineOfSight } from './map.js';

export const DRONE_Y = 0.68;
export const CATCH = 0.45;
const SPEED = { patrol: 0.9, search: 1.3, hunt: 1.9 };   // walk 1.5, run 2.6
const SIGHT_LIT = 7.5, SIGHT_DIM = 2.2, HEAR_RUN = 4.5;    // cells
const LOSE_AFTER = 3.5;                                     // seconds without contact
export const EYE_COLORS = { patrol: [0.3, 0.6, 1.0], search: [1.0, 0.62, 0.15], hunt: [1.0, 0.12, 0.08] };

export function createDrone(L, seed) {
  return {
    x: L.droneStart[0], z: L.droneStart[1], y: DRONE_Y, path: [], mode: 'patrol',
    lastSeen: null, sinceContact: 0, repath: 0, eye: [...EYE_COLORS.patrol],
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

// Can the drone notice the player right now? (sight or sound)
export function senses(d, L, p) {
  const dist = Math.hypot(p.x - d.x, p.z - d.z);
  if (p.running && dist < HEAR_RUN) return true;
  return dist < (p.torchLit ? SIGHT_LIT : SIGHT_DIM) && lineOfSight(L, d.x, d.z, p.x, p.z);
}

// p: { x, z, torchLit, running }. Returns 'spotted' | 'lost' | 'caught' | null.
export function updateDrone(d, L, dt, t, p, aggressive = true) {
  let event = null;
  if (aggressive) {
    const contact = senses(d, L, p);
    if (contact) {
      d.lastSeen = [p.x, p.z]; d.sinceContact = 0;
      if (d.mode !== 'hunt') { d.mode = 'hunt'; d.repath = 0; event = 'spotted'; }
    } else if (d.mode === 'hunt' && (d.sinceContact += dt) > LOSE_AFTER) {
      d.mode = 'search'; event = 'lost';
      d.path = findPath(L, d.x, d.z, d.lastSeen[0], d.lastSeen[1]);
    }
    if (d.mode === 'hunt' && (d.repath -= dt) <= 0) {
      d.repath = 0.5;
      // Chase the cell the player is in; the last stretch is a straight line.
      d.path = findPath(L, d.x, d.z, d.lastSeen[0], d.lastSeen[1]);
      if (contact) d.path.push([p.x, p.z]);
    }
  } else if (d.mode !== 'patrol') d.mode = 'patrol';
  if (!d.path.length) {
    if (d.mode === 'search') d.mode = 'patrol';
    if (d.mode === 'patrol') wander(d, L);
  }

  let step = SPEED[d.mode] * dt;
  while (step > 0 && d.path.length) {
    const [tx, tz] = d.path[0], dx = tx - d.x, dz = tz - d.z, dist = Math.hypot(dx, dz);
    if (dist <= step) { d.x = tx; d.z = tz; d.path.shift(); step -= dist; }
    else { d.x += (dx / dist) * step; d.z += (dz / dist) * step; step = 0; }
  }
  d.y = DRONE_Y + 0.04 * Math.sin(t * 1.3);
  // Eye colour eases towards the colour of the current mode.
  const target = EYE_COLORS[d.mode], k = Math.min(1, dt * 6);
  for (let i = 0; i < 3; i++) d.eye[i] += (target[i] - d.eye[i]) * k;
  if (aggressive && Math.hypot(p.x - d.x, p.z - d.z) < CATCH) event = 'caught';
  return event;
}

// Test hook: put the drone somewhere, calm, until it is updated again.
export function placeDrone(d, x, z) {
  d.x = x; d.z = z; d.y = DRONE_Y; d.path = []; d.mode = 'patrol'; d.eye = [...EYE_COLORS.patrol];
}
