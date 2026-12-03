// Measure the master-bus RMS over time after starting (calm, then hunted):
// node scripts/audiolevel.mjs  -> prints dBFS per second. A sanity check for the mix.
import { launch } from './chrome.mjs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const b = await launch();
const p = await b.newPage();
await p.goto(pathToFileURL(path.resolve('index.html')).href + '?scale=0.25&x=11.5&z=13.5&yaw=1.57');
await p.waitForFunction(() => window.dungeon && window.dungeon.fps > 0);
await p.click('#gate');
const db = (v) => (20 * Math.log10(Math.max(v, 1e-6))).toFixed(1);
const peakOver = (ms) => p.evaluate((ms) => new Promise((res) => {
  let peak = 0; const t0 = performance.now();
  const id = setInterval(() => { peak = Math.max(peak, window.dungeon.audioLevel()); if (performance.now() - t0 > ms) { clearInterval(id); res(peak); } }, 50);
}), ms);
const out = [];
for (let s = 0; s < 6; s++) out.push(`calm ${s}s ${db(await peakOver(1000))}`);
await p.evaluate(() => window.dungeon.placeDrone(16.5, 13.5));     // in view -> hunt
for (let s = 0; s < 3; s++) out.push(`hunt ${s}s ${db(await peakOver(1000))}`);
console.log(out.join('\n'));
await b.close();
