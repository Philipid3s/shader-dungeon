// Shared by the test/bench scripts: find a local Chrome or Edge and launch it
// headless with SwiftShader WebGL2 (works without a GPU). CHROME=/path overrides.
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

export function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const pf = process.env.PROGRAMFILES || 'C:\\Program Files', pf86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA || '';
  const cands = {
    win32: [`${pf}\\Google\\Chrome\\Application\\chrome.exe`, `${pf86}\\Google\\Chrome\\Application\\chrome.exe`,
      `${local}\\Google\\Chrome\\Application\\chrome.exe`, `${pf86}\\Microsoft\\Edge\\Application\\msedge.exe`, `${pf}\\Microsoft\\Edge\\Application\\msedge.exe`],
    darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'],
    linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'],
  }[process.platform] || [];
  const hit = cands.find((p) => existsSync(p));
  if (!hit) { console.error('No Chrome/Edge found. Set CHROME=/path/to/chrome.'); process.exit(1); }
  return hit;
}

export const launch = () => chromium.launch({
  executablePath: findChrome(), headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader',
    '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
});
