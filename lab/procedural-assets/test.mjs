// Headless check: loads the single HTML, no console errors, non-blank canvas,
// same seed => identical hashes/frame, different seed => different. Uses system Chrome.
import { chromium } from 'playwright-core';
import { mkdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
const file = 'file://' + resolve('voidlight-lab.html');
const shots = process.env.SHOTS_DIR || 'shots';
mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
async function run(seed, shot) {
  const p = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errs = [];
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto(file + (seed ? `?seed=${seed}` : ''));
  await p.waitForFunction(() => window.__lab);
  await p.keyboard.down('KeyW'); await p.waitForTimeout(600); await p.keyboard.up('KeyW');
  const hashes = await p.evaluate(() => window.__lab.hashes());
  const frame = await p.evaluate(() => window.__lab.frame());
  const stats = await p.evaluate(() => {
    const c = document.getElementById('c'), t = document.createElement('canvas');
    t.width = c.width; t.height = c.height; const g = t.getContext('2d'); g.drawImage(c, 0, 0);
    const d = g.getImageData(0, 0, t.width, t.height).data; const s = new Set(); let lit = 0;
    for (let i = 0; i < d.length; i += 4 * 97) { s.add(d[i] >> 4 << 8 | d[i + 1] >> 4 << 4 | d[i + 2] >> 4); if (d[i] + d[i + 1] + d[i + 2] > 30) lit++; }
    return { colors: s.size, lit, hud: document.getElementById('hud').textContent };
  });
  if (shot) await p.screenshot({ path: `${shots}/${shot}` });
  await p.close();
  return { errs, hashes, frame, stats };
}
const a1 = await run(42, 'voidlight-seed42.png'), a2 = await run(42), b = await run(7, 'voidlight-seed7.png');
ok(a1.errs.length === 0, 'no console/page errors ' + JSON.stringify(a1.errs));
ok(a1.stats.colors > 20 && a1.stats.lit > 100, `canvas non-blank (${a1.stats.colors} colour buckets, ${a1.stats.lit} lit samples)`);
ok(/FPS/.test(a1.stats.hud) && /KB/.test(a1.stats.hud), 'HUD: ' + a1.stats.hud);
ok(JSON.stringify(a1.hashes) === JSON.stringify(a2.hashes), 'seed 42 twice: identical asset hashes');
ok(a1.frame === a2.frame, 'seed 42 twice: identical rendered frame');
for (const k of Object.keys(a1.hashes)) ok(a1.hashes[k] !== b.hashes[k], `seed 42 vs 7: ${k} differs`);
ok(a1.frame !== b.frame, 'seed 42 vs 7: rendered frame differs');
ok(b.errs.length === 0, 'seed 7 no errors');
console.log('file bytes', statSync('voidlight-lab.html').size);
await browser.close();
process.exit(fails ? 1 : 0);
