// Unit tests for the drone's senses and state machine (`npm test`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadLevelData, lineOfSight } from '../src/map.js';
import { createDrone, updateDrone, placeDrone, senses } from '../src/drone.js';

const L = loadLevelData(42, 0);          // hand-made map: pillar hall row z = 13.5 is open
const player = (x, z, o = {}) => ({ x, z, torchLit: true, running: false, ...o });
const run = (d, p, secs, aggressive = true) => {
  const events = [];
  for (let t = 0; t < secs; t += 1 / 60) { const e = updateDrone(d, L, 1 / 60, t, p, aggressive); if (e) events.push(e); if (e === 'caught') break; }
  return events;
};

test('line of sight: open hall yes, through a wall no, through a pillar no', () => {
  assert.equal(lineOfSight(L, 11.5, 13.5, 18.5, 13.5), true);
  assert.equal(lineOfSight(L, 7.5, 13.5, 14.5, 13.5), false);      // wall at x = 8
  assert.equal(lineOfSight(L, 12.5, 11.5, 12.5, 13.5), false);     // pillar at (12.5, 12.5)
});

test('senses: lit torch is seen far, dimmed torch only up close, running is heard through walls', () => {
  const d = createDrone(L, 42); placeDrone(d, 14.5, 13.5);
  assert.equal(senses(d, L, player(9.5, 13.5)), true);                       // 5 cells, lit
  assert.equal(senses(d, L, player(9.5, 13.5, { torchLit: false })), false); // 5 cells, dim
  assert.equal(senses(d, L, player(13.0, 13.5, { torchLit: false })), true); // 1.5 cells, dim
  assert.equal(senses(d, L, player(14.5, 9.5)), false);                      // behind wall row 10
  assert.equal(senses(d, L, player(14.5, 11.5, { running: true })), true);   // heard
});

test('spots a lit player in view, hunts and catches a player who stands still', () => {
  const d = createDrone(L, 42); placeDrone(d, 14.5, 13.5);
  const ev = run(d, player(11.5, 13.5), 6);
  assert.equal(ev[0], 'spotted');
  assert.equal(ev[ev.length - 1], 'caught');
});

test('loses a hidden player, searches the last known spot, then patrols again', () => {
  const d = createDrone(L, 42); placeDrone(d, 14.5, 13.5);
  run(d, player(11.5, 13.5), 0.1);
  assert.equal(d.mode, 'hunt');
  // player vanished far away behind walls with the torch dimmed
  const ev = run(d, player(1.5, 1.5, { torchLit: false }), 15);
  assert.ok(ev.includes('lost'), JSON.stringify(ev));
  assert.equal(d.mode, 'patrol');
});

test('peaceful mode never hunts or catches', () => {
  const d = createDrone(L, 42); placeDrone(d, 14.5, 13.5);
  const ev = run(d, player(14.5, 13.5), 5, false);
  assert.deepEqual(ev, []);
  assert.equal(d.mode, 'patrol');
});

test('the drone never enters a wall cell', () => {
  for (const n of [0, 3, 6]) {
    const Ln = loadLevelData(7, n), d = createDrone(Ln, 7);
    for (let t = 0; t < 60; t += 1 / 30) {
      updateDrone(d, Ln, 1 / 30, t, player(-50, -50), true);
      assert.ok(Ln.walkable(Math.floor(d.x), Math.floor(d.z)), `level ${n} drone at ${d.x},${d.z}`);
    }
  }
});
