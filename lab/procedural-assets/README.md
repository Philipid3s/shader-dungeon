# Voidlight lab: procedural assets PoC

Proof of concept: a small kit of assets generated **entirely in code** (no image, audio or model files), integrated into a playable three.js scene and shipped as **one HTML file**.

Inspired by the idea behind Voidlight Depths by @kevin_t_ngo (a 164 KB single-file WebGL2 game with no assets). Only public descriptions of it were read; none of its code was read or copied.

## What is in the kit (`src/`)
| File | Content |
|---|---|
| `util.js` | `mulberry32` PRNG, hashed value noise, fBm, Voronoi (F1/F2), FNV hash for determinism checks |
| `tex.js` | Metal panel (fBm brushed metal + rust, seams and rivets drawn on a 2D canvas -> `CanvasTexture`) and rocky floor (Voronoi cracks + fBm -> `DataTexture`) |
| `geo.js` | Modular extruded corridor (seeded rib depth per segment) and a low-poly drone (seeded jitter, size and arm length), both hand-built `BufferGeometry` |
| `audio.js` | 3 Web Audio SFX with oscillators, noise and ADSR: footsteps (while moving), laser shot (Space), drone ambience (loop). Audio starts on the first key or click |
| `main.js` | Scene, WASD/arrow movement, HUD (seed, FPS, file size), `?seed=N` (default 42) |

## Build and run
```
cd lab/procedural-assets
npm ci
npm run build   # esbuild bundle + inline -> voidlight-lab.html
npm test        # headless Chrome check (needs Google Chrome; set CHROME=/path if elsewhere)
```
Open `voidlight-lab.html` directly (`file://` works), e.g. `voidlight-lab.html?seed=7`.
Versions are pinned exactly (three 0.187.0, esbuild 0.28.2, playwright-core 1.65.2) with `package-lock.json`.

## Size: the 60 KB target is NOT met
- `voidlight-lab.html`: **545,455 bytes raw (532.7 KiB), about 137.8 KB gzip**.
- Our own code (utils, textures, geometry, audio, scene) is only about **8 KB minified, 3.9 KB gzip**.
- The rest is three.js: even tree-shaken, `WebGLRenderer` (shader library, state, programs) is about 530 KB minified. A 60 KB budget with three's renderer is not reachable.
- What it would take: drop three's `WebGLRenderer` for a hand-written WebGL2 mini-renderer (what Voidlight does), keeping our generators as they are. Our assets are plain typed arrays, so they port easily. Not done here (out of scope for this PoC).

## Determinism
The same seed gives identical texture pixels, geometry vertices and rendered frame; a different seed changes all of them (checked by `test.mjs`, which renders a fixed-time frame). Footstep timing and audio use no `Math.random`.

## Limits
Flat shading and basic lighting only, no collision beyond clamping to the corridor, no gameplay or music, WebGL2 only (no WebGPU), keyboard only (no mobile). The headless test checks the page, the canvas and determinism; it cannot verify how the audio sounds (only that the context starts and runs).
