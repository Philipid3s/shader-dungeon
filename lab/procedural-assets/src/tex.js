import { CanvasTexture, DataTexture, RGBAFormat, RepeatWrapping, SRGBColorSpace, LinearFilter, LinearMipmapLinearFilter } from 'three';
import { fbm, voronoi, hash2 } from './util.js';
const N = 128;
function wrap(t) {
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.generateMipmaps = true; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}
// Metal panel: fbm-brushed base drawn into a 2D canvas, then panel seams + rivets
// drawn with canvas primitives. Returns { tex: CanvasTexture, px: Uint8ClampedArray }.
export function metalPanel(seed) {
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  const img = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const brushed = fbm(x * 0.02, y * 0.6, seed, 4); // stretched -> brushed look
    const rust = fbm(x / 24, y / 24, seed + 9, 4);
    const v = 70 + brushed * 70;
    const i = (y * N + x) * 4;
    const r = rust > 0.62 ? (rust - 0.62) * 260 : 0;
    img.data[i] = v + r; img.data[i + 1] = v * 0.95 + r * 0.4; img.data[i + 2] = v * 1.05; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  g.strokeStyle = 'rgba(0,0,0,.65)'; g.lineWidth = 3;
  g.strokeRect(1.5, 1.5, N - 3, N - 3);
  g.beginPath(); g.moveTo(0, N / 2); g.lineTo(N, N / 2); g.moveTo(N / 2, 0); g.lineTo(N / 2, N); g.stroke();
  g.fillStyle = 'rgba(210,215,225,.8)';
  for (const [x, y] of [[10, 10], [N - 10, 10], [10, N - 10], [N - 10, N - 10]]) {
    g.beginPath(); g.arc(x, y, 3 + hash2(x, y, seed) * 1.5, 0, 6.2832); g.fill();
  }
  return { tex: wrap(new CanvasTexture(c)), px: g.getImageData(0, 0, N, N).data };
}
// Rocky floor: voronoi cracks + fbm shading written straight into a DataTexture.
export function rockFloor(seed) {
  const d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N * 6, v = y / N * 6;
    const [f1, f2] = voronoi(u, v, seed);
    const edge = Math.min(1, (f2 - f1) * 4);       // dark at cell borders
    const grain = fbm(u * 4, v * 4, seed + 3, 4);
    const k = (50 + grain * 90) * (0.35 + 0.65 * edge);
    const i = (y * N + x) * 4;
    d[i] = k * 1.1; d[i + 1] = k * 0.95; d[i + 2] = k * 0.85; d[i + 3] = 255;
  }
  const t = new DataTexture(d, N, N, RGBAFormat);
  return { tex: wrap(t), px: d };
}
