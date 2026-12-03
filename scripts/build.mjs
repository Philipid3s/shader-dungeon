// Bundle src/ into ONE self-contained index.html (esbuild, minified JS; GLSL is kept as written).
//   node scripts/build.mjs          write index.html
//   node scripts/build.mjs --check  fail if index.html is not what src/ builds to (used by CI)
// The HUD shows the exact byte size of the output: the size is injected as a
// define and the build is repeated until that number is stable.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'index.html');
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

if (process.argv.includes('--check')) {
  const cur = existsSync(out) ? readFileSync(out, 'utf8') : '';
  if (cur !== html) {
    console.error('index.html is out of date (or has CRLF line endings): run `npm run build` and commit it.');
    process.exit(1);
  }
  console.log(`index.html is up to date (${bytes} B, ${gz} B gzip)`);
} else {
  writeFileSync(out, html);
  console.log(`index.html ${bytes} B raw, ${gz} B gzip (limit ${LIMIT} B)`);
}
if (bytes > LIMIT) { console.error(`index.html is over the ${LIMIT} B budget`); process.exit(1); }
