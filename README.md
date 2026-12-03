# Shader Dungeon

A torch-lit dungeon built into **one self-contained, static `index.html`** (~24 KB, ~11 KB gzip;
budget 50 KB). No asset files: the level, every texture, the drone mesh and all sound are
generated in code from a seed. It runs from `file://`, from any static host, or from GitHub Pages.

![Pillar hall with the drone](docs/screenshot.png)

It merges two earlier prototypes: the **WebGL2 shader dungeon** (DDA-traced level, soft
shadows, torch light) and the **Voidlight lab** (seeded procedural textures, geometry and Web
Audio). The lab used three.js and weighed 545 KB. Here its generators feed the dungeon's
hand-written renderer, so the combined game is about 23× smaller. The lab's original code is
in git history (`0c542f4`).

## Play

- Open `index.html` in a desktop browser with WebGL2 (Chrome, Edge, Firefox, Safari 15+).
- Click to start (pointer lock, sound on). `WASD` move, mouse look, `←` `→` turn, `Shift` run.
- Goal: find the glowing rune (exit) in the far corner. A drone patrols the pillar hall: follow
  its hum (stereo-panned, louder when close).

| URL option | Effect |
| --- | --- |
| `?seed=N` (default 42) | seed for all generated assets: floor stones, brick tint, drone metal, drone shape, footstep sounds |
| `?scale=auto` (default) | adaptive render resolution (0.3–1.0) targeting ~40–60 FPS |
| `?scale=0.5` | fixed render scale (0.1–2); the canvas is upscaled with nearest filtering |
| `?x=11.5&z=13.5&yaw=1.57&pitch=0` | start pose (useful for comparable screenshots) |

The HUD shows FPS, frame time, render resolution, scale, the exact byte size of `index.html`,
the seed and the audio state.

## Layout

```
src/template.html   markup + CSS; the bundled script is inlined here
src/main.js         input, collisions, WebGL2 setup, two-pass render loop, HUD, test hook
src/shaders.js      GLSL: shared chunk + world (fullscreen) and drone (raster) programs
src/map.js          the level as a string grid, drone patrol path
src/gen/util.js     mulberry32 PRNG, lattice hash, tileable value noise / fBm / Voronoi, FNV hash
src/gen/tex.js      flagstone floor (tileable Voronoi + fBm, mortar mask in alpha), riveted metal
src/gen/geo.js      seeded low-poly drone as a flat-shaded triangle soup
src/gen/audio.js    footsteps, drone hum, win chime: oscillators + seeded noise + ADSR
scripts/build.mjs   esbuild bundle -> index.html (and --check for CI)
scripts/smoke.mjs   headless browser test     scripts/bench.mjs  frame-time benchmark
test/gen.test.mjs   Node unit tests for the generators
```

`index.html` is a **built file that is committed**, so the repo can be served as is. Edit `src/`,
then `npm run build`. CI fails if `index.html` doesn't match what `src/` builds to.

## How it renders

Two passes per frame, sharing one GLSL chunk (camera, grid SDF, shadows, lighting, post):

1. **World pass**: one fullscreen triangle. Per pixel: camera ray → analytic floor/ceiling
   planes → `traceGrid()`, a DDA walk over the map (stored as an `R8UI` texture), with an exact
   ray/circle test for pillars. Materials: procedural brick and moss (in-shader, hash offset by the
   seed), the seeded flagstone **texture** on the floor (mipmapped, repeat-wrapped), beamed ceiling,
   animated exit rune. Lighting: a flickering torch with **soft shadows** (sphere tracing a 3×3-cell
   SDF), plus unshadowed rune and drone-eye lights and contact AO. Then fog, ACES tone map,
   vignette, gamma and dither. The pass **writes `gl_FragDepth`** using the same projection as pass 2.
2. **Drone pass**: the seeded mesh, rasterised with a normal depth test, so walls and pillars
   correctly hide it. It is lit by the same torch, with shadows and fog, and textured with the seeded metal.

The map strings also drive circle-vs-cell collisions in JS, so what you see is what you collide with.

## Develop and test

```
npm ci
npm run build    # src/ -> index.html (fails over 50 KB)
npm test         # generator unit tests (determinism, tiling, mesh sanity), plain Node
npm run smoke    # headless Chrome/Edge: play-through, drone visibility/occlusion, seeds, HUD size
node scripts/bench.mjs [a.html b.html]   # compare frame times of builds
```

The smoke test serves the repo with a built-in Node server and finds Chrome or Edge on
Windows, macOS or Linux (or set `CHROME=/path`). It uses SwiftShader, so no GPU is needed.
Screenshots go to `shots/` (gitignored). Line endings are forced to LF (`.gitattributes`), so the
byte size shown in the HUD is the same on every OS.

FPS in headless SwiftShader (a CPU rasteriser) is much lower than on any real GPU. Use
`bench.mjs` to compare builds on the same machine, not as absolute numbers.

## Hosting (GitHub Pages)

`.github/workflows/ci.yml` runs the build check, unit tests and smoke test on every push and PR,
then on `master` publishes `index.html` to GitHub Pages. One-time setup: **Settings → Pages →
Build and deployment → Source: GitHub Actions**. Any other static host works too: upload `index.html`.

## Scope

In: hand-written grid map, DDA-traced walls, torch light with flicker and soft shadows, fog, seeded
procedural textures, mesh and audio, a patrolling drone (ambient, harmless), WASD + mouse with grid
collisions, adaptive resolution, FPS and size HUD.

Out for now: combat, inventory, procedurally generated levels, WebGPU, touch controls.
