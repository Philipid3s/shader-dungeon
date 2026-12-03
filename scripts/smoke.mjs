/**
 * Headless smoke test for the built index.html (`npm run smoke`).
 *
 * - serves the repo root with a tiny built-in Node static server
 * - loads the page in system Chrome / Edge (SwiftShader WebGL2, no GPU needed)
 * - fails on page errors / console errors / blank frames
 * - plays: start gate, audio starts, walk into a wall, turn, walk a corridor, reach the exit
 * - checks the drone: visible in the pillar hall, hidden behind a wall (depth integration)
 * - checks the hunt: a drone in view spots the player, catches them, and the level restarts
 * - checks touch (virtual stick via CDP touch events) and gamepad (mocked navigator.getGamepads)
 * - checks the PWA: manifest + icons served, service worker installs, game reloads offline
 * - checks seeds: same seed -> identical frame and asset hashes, other seed -> different
 * - checks the HUD byte size against the file on disk, and the 50 KB budget
 * - writes screenshots to shots/ (gitignored)
 *
 * Env: CHROME=/path/to/chrome (else auto-detected), SMOKE_SCALE (default 0.5), SMOKE_PORT (8765)
 */
import { launch } from './chrome.mjs';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = path.join(root, 'shots');
const port = Number(process.env.SMOKE_PORT || 8765);
const scale = process.env.SMOKE_SCALE || '0.5';
const base = `http://127.0.0.1:${port}/index.html`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);

mkdirSync(shots, { recursive: true });
const size = statSync(path.join(root, 'index.html')).size;

const TYPES = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const server = createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, base).pathname).replace(/^\/+/, '') || 'index.html';
  const file = path.resolve(root, rel);
  if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(port, '127.0.0.1', r));

const problems = [];
let browser;
try {
  browser = await launch();
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/i.test(m.text())) problems.push(`console.error: ${m.text()}`); });
  // Peaceful by default so the play-through checks are not interrupted by the drone;
  // the hunt itself is checked separately with &peaceful=0.
  const open = async (q = '') => {
    await page.goto(`${base}?scale=${scale}${/peaceful=/.test(q) ? '' : '&peaceful=1'}${q}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.dungeon && window.dungeon.fps > 0, null, { timeout: 30000 });
  };
  const hideGate = () => page.evaluate(() => document.getElementById('gate').classList.add('hidden'));

  // 1) start position, gate dismissed by a real click -> audio context runs
  await open();
  await page.click('#gate');
  await page.waitForFunction(() => document.getElementById('gate').classList.contains('hidden'));
  const s1 = await page.evaluate(() => window.dungeon.sample());
  log('frame stats @start:', JSON.stringify(s1));
  if (s1.mean < 3 || s1.std < 2) problems.push(`frame looks blank at start: ${JSON.stringify(s1)}`);
  await page.waitForFunction(() => window.dungeon.audio === 'running', null, { timeout: 5000 })
    .catch(() => problems.push('audio context did not start after the click'));
  log('audio:', await page.evaluate(() => window.dungeon.audio));
  // the generated music (pad + reverb) must actually produce signal within a few seconds
  await page.waitForFunction(() => window.dungeon.audioLevel() > 0.002, null, { timeout: 8000, polling: 200 })
    .catch(() => problems.push('no audio signal from the music after starting'));
  log('audio level (RMS):', (await page.evaluate(() => window.dungeon.audioLevel())).toFixed(4));
  await page.screenshot({ path: path.join(shots, '01-start.png') });

  // 2) walk forward into the first wall: must move, must not pass through
  const p0 = await page.evaluate(() => ({ ...window.dungeon.player }));
  await page.keyboard.down('KeyW'); await sleep(3500); await page.keyboard.up('KeyW');
  const p1 = await page.evaluate(() => ({ ...window.dungeon.player }));
  log(`walk: x ${p0.x.toFixed(2)} -> ${p1.x.toFixed(2)} (wall face at x=5, radius 0.22)`);
  if (!(p1.x > p0.x + 1)) problems.push('player did not move forward');
  if (p1.x > 5 - 0.2) problems.push(`player went through the wall: x=${p1.x}`);
  await page.screenshot({ path: path.join(shots, '02-after-walk.png') });

  // 3) turn right (arrow key): now facing the side corridor going south (+z)
  await page.keyboard.down('ArrowRight'); await sleep(700); await page.keyboard.up('ArrowRight');
  await page.keyboard.down('KeyW'); await sleep(1200); await page.keyboard.up('KeyW');
  const p2 = await page.evaluate(() => ({ ...window.dungeon.player }));
  log(`turn+walk: z ${p1.z.toFixed(2)} -> ${p2.z.toFixed(2)}`);
  if (!(p2.z > p1.z + 0.5)) problems.push('player did not move down the side corridor after turning right');
  await page.screenshot({ path: path.join(shots, '03-after-turn.png') });

  // 4) fixed poses for comparable shots: pillar hall (with drone) + exit rune
  for (const [name, q] of [['04-pillar-hall', '&x=11.5&z=13.5&yaw=1.57'], ['05-exit-rune', '&x=22.5&z=17.5&yaw=0&pitch=-0.35']]) {
    await open(q); await hideGate();
    const s = await page.evaluate(() => window.dungeon.sample());
    log(`frame stats @${name}:`, JSON.stringify(s));
    if (s.mean < 3 || s.std < 2) problems.push(`frame looks blank at ${name}`);
    await page.screenshot({ path: path.join(shots, `${name}.png`) });
  }

  // 5) drone: drawn when in view, hidden by the depth written by the world pass.
  //    The game loop is paused and the drone parked in the pillar hall so frames are reproducible.
  const park = () => page.evaluate(() => { window.dungeon.pause(true); window.dungeon.placeDrone(14.5, 13.5); });
  await open('&x=11.5&z=13.5&yaw=1.57'); await hideGate(); await park();
  const vis = await page.evaluate(() => [window.dungeon.frame(0, true).hash, window.dungeon.frame(0, false).hash]);
  log('drone in view changes the frame:', vis[0] !== vis[1]);
  if (vis[0] === vis[1]) problems.push('drone not visible in the pillar hall');
  await open('&x=7.5&z=13.5&yaw=1.57'); await hideGate(); await park(); // wall at x=8 between player and drone
  const occ = await page.evaluate(() => [window.dungeon.frame(0, true).hash, window.dungeon.frame(0, false).hash]);
  log('drone behind a wall is hidden:', occ[0] === occ[1]);
  if (occ[0] !== occ[1]) problems.push('drone drawn through a wall (depth integration broken)');

  // 5b) the hunt: drone 3 cells ahead in the open hall, lit torch -> spotted, caught, retry
  await open('&peaceful=0&x=11.5&z=13.5&yaw=1.57');
  await page.click('#gate');
  await page.evaluate(() => window.dungeon.placeDrone(14.5, 13.5));
  await page.waitForFunction(() => window.dungeon.drone.mode === 'hunt', null, { timeout: 5000 })
    .catch(() => problems.push('drone did not start hunting a lit player in plain view'));
  await page.screenshot({ path: path.join(shots, '05b-hunted.png') });
  await page.waitForFunction(() => window.dungeon.state.caught, null, { timeout: 10000 })
    .catch(() => problems.push('drone did not catch a player standing still'));
  const caughtShown = await page.evaluate(() => !document.getElementById('caught').classList.contains('hidden'));
  log('hunt: spotted, caught, overlay shown:', caughtShown, 'music danger:', (await page.evaluate(() => window.dungeon.state.danger)).toFixed(2));
  if (!((await page.evaluate(() => window.dungeon.state.danger)) > 0.1)) problems.push('music danger did not rise during the hunt');
  if (!caughtShown) problems.push('caught screen not shown');
  await page.click('#caught');
  const retry = await page.evaluate(() => ({ ...window.dungeon.state, p: { ...window.dungeon.player }, start: window.dungeon.level.start, mode: window.dungeon.drone.mode }));
  if (retry.caught || !retry.playing || retry.p.x !== retry.start[0] || retry.mode !== 'patrol') problems.push(`retry after caught is wrong: ${JSON.stringify(retry)}`);

  // 5c) gamepad: Start begins play, left stick up walks forward (start corridor runs +x)
  {
    const gp = await browser.newPage({ viewport: { width: 960, height: 540 } });
    gp.on('pageerror', (e) => problems.push(`gamepad pageerror: ${e}`));
    await gp.addInitScript(() => {
      window.__pad = { connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
      navigator.getGamepads = () => [window.__pad];
    });
    await gp.goto(`${base}?scale=0.25&peaceful=1`, { waitUntil: 'load' });
    await gp.waitForFunction(() => window.dungeon && window.dungeon.fps > 0, null, { timeout: 30000 });
    await gp.evaluate(() => { window.__pad.buttons[9].pressed = true; });
    await gp.waitForFunction(() => window.dungeon.state.playing, null, { timeout: 5000 }).catch(() => problems.push('gamepad Start did not begin play'));
    await gp.evaluate(() => { window.__pad.buttons[9].pressed = false; window.__pad.axes[1] = -1; });
    await sleep(1500);
    const gx = await gp.evaluate(() => { window.__pad.axes[1] = 0; return window.dungeon.player.x; });
    log(`gamepad: walked to x=${gx.toFixed(2)}`);
    if (!(gx > 2)) problems.push('gamepad stick did not move the player');
    await gp.close();
  }

  // 5d) touch: tap the gate, drag the left-half stick upwards -> walk forward
  {
    const ctx = await browser.newContext({ viewport: { width: 800, height: 450 }, hasTouch: true, isMobile: true });
    const tp = await ctx.newPage();
    tp.on('pageerror', (e) => problems.push(`touch pageerror: ${e}`));
    await tp.goto(`${base}?scale=0.25&peaceful=1`, { waitUntil: 'load' });
    await tp.waitForFunction(() => window.dungeon && window.dungeon.fps > 0, null, { timeout: 30000 });
    await tp.tap('#gate');
    await tp.waitForFunction(() => window.dungeon.state.playing, null, { timeout: 5000 }).catch(() => problems.push('tap did not begin play'));
    const cdp = await ctx.newCDPSession(tp);
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
    await touch('touchStart', [{ x: 150, y: 330 }]);
    await touch('touchMove', [{ x: 150, y: 260 }]);
    await sleep(1500);
    await touch('touchEnd', []);
    const t = await tp.evaluate(() => ({ x: window.dungeon.player.x, ui: !!document.getElementById('touch') }));
    log(`touch: UI shown ${t.ui}, walked to x=${t.x.toFixed(2)}`);
    if (!t.ui) problems.push('touch controls not shown after a touch');
    if (!(t.x > 2)) problems.push('touch stick did not move the player');
    await tp.screenshot({ path: path.join(shots, '05d-touch.png') });
    await ctx.close();
  }

  // 5e) PWA: manifest linked, icons load, service worker controls the page, offline reload works
  {
    const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
    const pw = await ctx.newPage();
    pw.on('pageerror', (e) => problems.push(`pwa pageerror: ${e}`));
    await pw.goto(`${base}?scale=0.25&peaceful=1`, { waitUntil: 'load' });
    const sw = await pw.evaluate(() => Promise.race([
      navigator.serviceWorker.ready.then((r) => !!r.active),
      new Promise((r) => setTimeout(() => r(false), 10000))]));
    const man = await pw.evaluate(async () => {
      const link = document.querySelector('link[rel=manifest]');
      if (!link) return null;
      const m = await (await fetch(link.href)).json();
      const icons = await Promise.all(m.icons.map(async (i) => (await fetch(i.src)).headers.get('content-type')));
      return { name: m.name, icons };
    });
    log('pwa: service worker active', sw, 'manifest', JSON.stringify(man));
    if (!sw) problems.push('service worker did not activate');
    if (!man || man.icons.some((t) => t !== 'image/png')) problems.push('manifest or icons missing');
    await pw.reload({ waitUntil: 'load' });                     // now controlled by the worker
    await ctx.setOffline(true);
    await pw.goto(`${base}?scale=0.25&peaceful=1&level=2`, { waitUntil: 'load' }).catch((e) => problems.push(`offline navigation failed: ${e.message.split('\n')[0]}`));
    const off = await pw.waitForFunction(() => window.dungeon && window.dungeon.fps > 0, null, { timeout: 15000 })
      .then(() => pw.evaluate(() => ({ level: window.dungeon.level.n, ...window.dungeon.sample() }))).catch(() => null);
    log('pwa: offline reload ->', JSON.stringify(off));
    if (!off || off.level !== 2 || off.mean < 3) problems.push('game did not load offline from the service worker cache');
    await ctx.close();
  }

  // 6) seeds: deterministic assets + frame, and the seed really changes them
  const shot = async (seed) => {
    await open(`&seed=${seed}&x=11.5&z=13.5&yaw=1.57&pitch=-0.3`); await hideGate(); await park();
    return page.evaluate(() => ({ frame: window.dungeon.frame(1).hash, assets: window.dungeon.hashes(), seed: window.dungeon.seed }));
  };
  const a1 = await shot(42), a2 = await shot(42), b = await shot(7), z0 = await shot(0);
  log('seed 42:', JSON.stringify(a1), '\nseed 7:', JSON.stringify(b));
  if (JSON.stringify(a1) !== JSON.stringify(a2)) problems.push('seed 42 twice gave different results');
  for (const k of Object.keys(a1.assets)) if (a1.assets[k] === b.assets[k]) problems.push(`seed 7 did not change asset ${k}`);
  if (a1.frame === b.frame) problems.push('seed 7 did not change the rendered frame');
  if (z0.seed !== 0) problems.push(`?seed=0 was read as ${z0.seed}`);

  // 7) reaching the exit cell shows the win screen
  await open('&x=22.5&z=19.5&yaw=0');
  await page.click('#gate');
  await page.keyboard.down('KeyW'); await sleep(2000); await page.keyboard.up('KeyW');
  const won = await page.evaluate(() => !document.getElementById('win').classList.contains('hidden'));
  log('exit reached -> win screen:', won);
  if (!won) problems.push('win screen not shown after walking onto the exit');
  await page.screenshot({ path: path.join(shots, '06-win.png') });
  await page.click('#win');
  const next = await page.evaluate(() => ({ n: window.dungeon.level.n, url: location.search, p: { ...window.dungeon.player }, start: window.dungeon.level.start }));
  log('after win -> level', next.n, next.url);
  if (next.n !== 1 || !/level=1/.test(next.url)) problems.push(`win did not advance to level 1: ${JSON.stringify(next)}`);
  if (next.p.x !== next.start[0] || next.p.z !== next.start[1]) problems.push('player not at the start of the new level');

  // 8) generated levels: load, render, walk from the start without errors
  for (const n of [1, 5]) {
    await open(`&level=${n}`); await hideGate();
    const s = await page.evaluate(() => ({ ...window.dungeon.sample(), level: window.dungeon.level.n, w: window.dungeon.level.w, sdfMs: window.dungeon.sdfMs }));
    log(`level ${n}:`, JSON.stringify(s));
    if (s.level !== n) problems.push(`?level=${n} loaded level ${s.level}`);
    if (s.mean < 3 || s.std < 2) problems.push(`frame looks blank at the start of level ${n}`);
    await page.screenshot({ path: path.join(shots, `07-level${n}.png`) });
  }

  // 9) FPS after a few seconds at the fixed scale, HUD size == disk size
  await open('&x=11.5&z=13.5&yaw=1.57');
  await sleep(4000);
  const hud = await page.evaluate(() => document.getElementById('hud').textContent);
  const fps = await page.evaluate(() => window.dungeon.fps);
  log('HUD:\n' + hud);
  log(`FPS (scale ${scale}, headless SwiftShader): ${fps.toFixed(1)}`);
  log(`index.html on disk: ${size} bytes (limit 51200)`);
  if (size > 50 * 1024) problems.push(`index.html too big: ${size} B`);
  if (!hud.includes(`index.html ${size} B`)) problems.push('HUD file size does not match disk size (rebuild? CRLF checkout?)');
} catch (e) {
  problems.push(String(e && e.stack || e));
} finally {
  if (browser) await Promise.race([browser.close(), sleep(5000)]).catch(() => {});
  server.close();
}

if (problems.length) { console.error('SMOKE FAILED:\n- ' + problems.join('\n- ')); process.exitCode = 1; }
else log('SMOKE PASSED (screenshots in shots/)');
