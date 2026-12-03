// Bundle src/ into ONE self-contained index.html (esbuild, minified JS; GLSL is kept as written).
//   node scripts/build.mjs          write index.html (+ optional PWA files, see scripts/pwa.mjs)
//   node scripts/build.mjs --check  fail if any output is not what src/ builds to (used by CI)
// The HUD shows the exact byte size of the output: the size is injected as a
// define and the build is repeated until that number is stable.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { icon, manifest, serviceWorker } from './pwa.mjs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIMIT = 50 * 1024;
const tpl = readFileSync(path.join(root, 'src/template.html'), 'utf8').replace(/\r\n/g, '\n');

async function pack(size) {
  const r = await build({
    entryPoints: [path.join(root, 'src/main.js')], bundle: true, minify: true, format: 'iife',
    target: 'es2020', write: false, legalComments: 'none', charset: 'utf8',
    define: { __SIZE__: JSON.stringify(size) },
  });
  const js = r.outputFiles[0].text.trim().replace(/<\/script/gi, '<\\/script');
  return tpl.replace('/*SCRIPT*/', () => js);
}

let html = await pack('? B');
for (let i = 0; i < 5; i++) {
  const next = await pack(`${Buffer.byteLength(html)} B`);
  if (next === html) break;
  html = next;
}
const bytes = Buffer.byteLength(html), gz = gzipSync(html, { level: 9 }).length;

const outputs = {
  'index.html': Buffer.from(html),
  'sw.js': Buffer.from(serviceWorker(html)),
  'manifest.webmanifest': Buffer.from(manifest()),
  'icons/icon-192.png': icon(192),
  'icons/icon-512.png': icon(512),
};

if (process.argv.includes('--check')) {
  const stale = Object.entries(outputs).filter(([f, buf]) => {
    const p = path.join(root, f);
    return !existsSync(p) || !readFileSync(p).equals(buf);
  }).map(([f]) => f);
  if (stale.length) {
    console.error(`Out of date (or CRLF line endings): ${stale.join(', ')}. Run "npm run build" and commit.`);
    process.exit(1);
  }
  console.log(`index.html and PWA files are up to date (${bytes} B, ${gz} B gzip)`);
} else {
  mkdirSync(path.join(root, 'icons'), { recursive: true });
  for (const [f, buf] of Object.entries(outputs)) writeFileSync(path.join(root, f), buf);
  console.log(`index.html ${bytes} B raw, ${gz} B gzip (limit ${LIMIT} B) + sw.js, manifest, 2 icons`);
}
if (bytes > LIMIT) { console.error(`index.html is over the ${LIMIT} B budget`); process.exit(1); }
