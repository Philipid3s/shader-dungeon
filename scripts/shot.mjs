// Screenshot helper: node scripts/shot.mjs out.png "query" [file.html] [t]
// Renders a fixed-time frame (dungeon.frame(t)) at the given URL query and saves it.
import { launch } from './chrome.mjs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const [out, q = '', file = 'index.html', t = '1'] = process.argv.slice(2);
const b = await launch();
const p = await b.newPage({ viewport: { width: 960, height: 540 } });
p.on('pageerror', (e) => console.error('pageerror', e));
await p.goto(pathToFileURL(path.resolve(file)).href + '?scale=1&' + q);
await p.waitForFunction(() => window.dungeon);
const info = await p.evaluate(async (t) => {
  document.getElementById('gate').classList.add('hidden');
  document.getElementById('hud').style.display = 'none';
  await new Promise((r) => requestAnimationFrame(r));
  window.dungeon.pause(true); window.dungeon.frame(t);
  return { sdfMs: window.dungeon.sdfMs };
}, Number(t));
await p.screenshot({ path: out });
console.log(out, JSON.stringify(info));
await b.close();
