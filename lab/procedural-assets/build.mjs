// esbuild bundle -> inline into ONE html. Run twice so the HUD can show the final size.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const tpl = readFileSync('src/index.template.html', 'utf8');
async function pack(size) {
  const r = await build({
    entryPoints: ['src/main.js'], bundle: true, minify: true, treeShaking: true,
    format: 'iife', target: 'es2020', write: false, legalComments: 'none',
    define: { 'window.__SIZE__': JSON.stringify(size), 'process.env.NODE_ENV': '"production"' },
  });
  return tpl.replace('/*SCRIPT*/', () => r.outputFiles[0].text.replace(/<\/script/g, '<\\/script'));
}
let html = await pack('size ?');
const fmt = (n) => (n / 1024).toFixed(1) + ' KB';
for (let i = 0; i < 2; i++) {
  const b = Buffer.byteLength(html), gz = gzipSync(html, { level: 9 }).length;
  html = await pack(`${fmt(b)} raw / ${fmt(gz)} gz`);
}
writeFileSync('voidlight-lab.html', html);
console.log('voidlight-lab.html', Buffer.byteLength(html), 'bytes raw,', gzipSync(html, { level: 9 }).length, 'bytes gzip');
