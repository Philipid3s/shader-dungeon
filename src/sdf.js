// Bake the level's 2D signed distance field (xz plane) into a float grid, once
// per level. The shader reads it with one bilinear fetch instead of evaluating
// 9 cells per call, so soft shadows and AO get much cheaper, and the distances
// are exact up to MAX_D (beyond the 3x3 neighbourhood), which allows longer
// sphere-tracing steps.
export const SDF_RES = 12;   // texels per cell
const MAX_D = 1.5;           // cells; farther distances are clamped (shadow steps are capped at 1)

export function bakeSdf(cellAt, MW, MH, pillarR) {
  const W = MW * SDF_RES, H = MH * SDF_RES, out = new Float32Array(W * H);
  const R = Math.ceil(MAX_D);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const px = (i + 0.5) / SDF_RES, pz = (j + 0.5) / SDF_RES;
    const cx = Math.floor(px), cz = Math.floor(pz);
    let d = MAX_D;
    for (let z = cz - R; z <= cz + R; z++) for (let x = cx - R; x <= cx + R; x++) {
      const k = cellAt(x, z);
      const lx = px - x - 0.5, lz = pz - z - 0.5;
      if (k === 1 || k === 2) {
        const bx = Math.abs(lx) - 0.5, bz = Math.abs(lz) - 0.5;
        const ox = bx > 0 ? bx : 0, oz = bz > 0 ? bz : 0;
        const e = Math.sqrt(ox * ox + oz * oz) + Math.min(Math.max(bx, bz), 0);
        if (e < d) d = e;
      } else if (k === 3) {
        const e = Math.sqrt(lx * lx + lz * lz) - pillarR;
        if (e < d) d = e;
      }
    }
    out[j * W + i] = d;
  }
  return { data: out, W, H };
}
