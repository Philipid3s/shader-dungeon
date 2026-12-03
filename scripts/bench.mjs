// Frame-time benchmark: `node scripts/bench.mjs [file.html ...]` (default index.html).
// Renders fixed poses at a fixed scale in headless SwiftShader and reports the
// median frame time of dungeon.frame() calls. CPU rasteriser: compare relative
// numbers between builds on the same machine, not absolute FPS.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const files = process.argv.slice(2).length ? process.argv.slice(2) : ['index.html'];
const scale = process.env.BENCH_SCALE || '0.5';
const POSES = { hall: 'x=11.5&z=13.5&yaw=1.57', corridor: 'x=22.5&z=17.5&yaw=0&pitch=-0.35', start: 'x=1.5&z=1.5&yaw=1.57' };
const chrome = process.env.CHROME || ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync);

let current = '';
const server = createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(readFileSync(current)));
await new Promise((r) => server.listen(8766, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: chrome, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
for (const f of files) {
  current = path.resolve(f);
  const row = [];
  for (const [name, q] of Object.entries(POSES)) {
    await page.goto(`http://127.0.0.1:8766/?scale=${scale}&${q}`);
    await page.waitForFunction(() => window.dungeon);
    const ms = await page.evaluate(() => {
      const d = window.dungeon, run = () => d.sample();
      run(0); const times = [];
      for (let i = 0; i < 15; i++) { const t0 = performance.now(); run(i * 0.1); times.push(performance.now() - t0); }
      return times.sort((a, b) => a - b)[7];
    });
    row.push(`${name} ${ms.toFixed(1)} ms`);
  }
  console.log(`${path.basename(f)} (${readFileSync(current).length} B): ${row.join(' | ')}`);
}
await browser.close(); server.close();
