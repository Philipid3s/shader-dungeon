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

- Play it at **https://philipid3s.github.io/shader-dungeon/**, or open `index.html` in any browser with
  WebGL2 (Chrome, Edge, Firefox, Safari 15+), on desktop or mobile.
- Click to start (pointer lock, sound on). `WASD` move, mouse look, `←` `→` turn, `Shift` run,
  `F` dim/light the torch, `M` music on/off.
- **Touch:** drag on the left half for a virtual stick, drag on the right half to look, RUN and
  TORCH buttons. **Gamepad:** left stick move, right stick look, A or RT run, Y or X torch,
  Start or A to begin.
- Goal: find the glowing rune (exit). Each exit leads to the next level: level 0 is the hand-made
  map, then levels are generated from the seed and grow up to 41×39 cells.
- **The drone hunts you.** It wanders the corridors until it sees you (line of sight: 7.5 cells
  with a lit torch, 2.2 with it dimmed) or hears you run (4.5 cells, even through walls). Then it
  chases you, faster than you walk but slower than you run. After 3.5 s without contact it searches
  where it last saw you, then gives up. If it touches you, you restart the level. Its eye shows its
  state (blue patrol, amber search, red hunt), and its hum is stereo-panned, louder when close and
  higher-pitched while hunting. Dimming the torch hides you, but you can barely see.
- **Generated soundtrack** (seeded key and mode): a slow pad walking a minor-mode progression,
  sparse echoing bells, and a pulsing bass that fades in, with rising tempo, while the drone hunts
  you. Everything, footsteps included, goes through a generated stone-room reverb.
- Each level has a timer; best times per seed and level are kept in `localStorage`.

| URL option | Effect |
| --- | --- |
| `?level=N` (default 0) | 0 = hand-made map; N ≥ 1 = generated level (maze, loops, pillar halls, moss), larger as N grows |
| `?peaceful=1` | the drone never hunts (explore mode; used by most smoke-test steps) |
| `?seed=N` (default 42) | seed for everything generated: levels, floor stones, brick tint, drone metal and shape, drone route, footsteps |
| `?scale=auto` (default) | adaptive render resolution (0.3–1.0) targeting ~40–60 FPS |
| `?scale=0.5` | fixed render scale (0.1–2); the canvas is upscaled with nearest filtering |
| `?x=11.5&z=13.5&yaw=1.57&pitch=0` | start pose (useful for comparable screenshots) |

The HUD shows FPS, frame time, render resolution, scale, the exact byte size of `index.html`,
the seed and the audio state.

## Layout

```
src/template.html   markup + CSS; the bundled script is inlined here
src/main.js         input, collisions, level loading, two-pass render loop, HUD, test hook
src/shaders.js      GLSL: shared chunk + world (fullscreen) and drone (raster) programs
src/map.js          hand-made level 0, level loading, BFS path finding
src/drone.js        drone state machine (patrol / hunt / search), senses, BFS movement
src/sdf.js          bakes the level's 2D wall distance field (shadows, AO) per level
src/gpu.js          WebGL2 program/texture helpers
src/input.js        keyboard + mouse, touch (virtual stick, look drag, buttons), gamepad -> one command
src/gen/level.js    seeded level generator: maze + braiding + pillar halls + moss, exit = farthest cell
src/gen/util.js     mulberry32 PRNG, lattice hash, tileable value noise / fBm / Voronoi, FNV hash
src/gen/tex.js      flagstone floor (tileable Voronoi + fBm, mortar mask in alpha), riveted metal
src/gen/geo.js      seeded low-poly drone as a flat-shaded triangle soup
src/gen/audio.js    footsteps, drone hum, alert, win chime, generated reverb: oscillators + seeded noise + ADSR
src/gen/music.js    generative soundtrack with a look-ahead scheduler; tension follows the drone
scripts/build.mjs   esbuild bundle -> index.html + PWA files (and --check for CI)
scripts/pwa.mjs     manifest, service worker, icons (with a tiny PNG encoder)
scripts/smoke.mjs   headless browser test     scripts/bench.mjs  frame-time benchmark
scripts/shot.mjs    fixed-frame screenshot    scripts/chrome.mjs shared headless Chrome launcher
scripts/audiolevel.mjs  master-bus loudness over time (calm vs hunted), to check the mix
test/*.test.mjs     Node unit tests: assets, levels (30 seed×level combos), path finding, drone AI
```

`index.html` is a **built file that is committed**, so the repo can be served as is. Edit `src/`,
then `npm run build`. CI fails if `index.html` doesn't match what `src/` builds to.

## How it renders

Two passes per frame, sharing one GLSL chunk (camera, grid SDF, shadows, lighting, post):

1. **World pass**: one fullscreen triangle. Per pixel: camera ray → analytic floor/ceiling
   planes → `traceGrid()`, a DDA walk over the map (stored as an `R8UI` texture), with an exact
   ray/circle test for pillars, stopped at 26 units (fog hides anything farther). Materials: procedural brick and moss (in-shader, hash offset by the
   seed), the seeded flagstone **texture** on the floor (mipmapped, repeat-wrapped), beamed ceiling,
   animated exit rune. Lighting: a flickering torch with **soft shadows** (sphere tracing the wall
   SDF, **baked per level** into an R16F texture: one bilinear fetch per step, about 2× faster than
   evaluating the cells in the shader), plus unshadowed rune and drone-eye lights and contact AO. Then fog, ACES tone map,
   vignette, gamma and dither. The pass **writes `gl_FragDepth`** using the same projection as pass 2.
2. **Drone pass**: the seeded mesh, rasterised with a normal depth test, so walls and pillars
   correctly hide it. It is lit by the same torch, with shadows and fog, and textured with the seeded metal.

The map strings also drive circle-vs-cell collisions in JS, so what you see is what you collide with.

## Develop and test

```
npm ci
npm run build    # src/ -> index.html (fails over 50 KB)
npm test         # unit tests (assets, level generator, path finding), plain Node
npm run smoke    # headless Chrome/Edge: play-through, hunt/caught/retry, touch + gamepad, next level,
                 # generated levels, drone occlusion, PWA offline reload, seeds, HUD size
node scripts/bench.mjs [a.html b.html]   # compare frame times of builds
```

The smoke test serves the repo with a built-in Node server and finds Chrome or Edge on
Windows, macOS or Linux (or set `CHROME=/path`). It uses SwiftShader, so no GPU is needed.
Screenshots go to `shots/` (gitignored). Line endings are forced to LF (`.gitattributes`), so the
byte size shown in the HUD is the same on every OS.

FPS in headless SwiftShader (a CPU rasteriser) is much lower than on any real GPU. Use
`bench.mjs` to compare builds on the same machine, not as absolute numbers.

## Offline and installable

The build also writes optional PWA files next to `index.html`: `manifest.webmanifest`, two icons
(`icons/`, drawn in code and PNG-encoded by the build, so still no image assets) and `sw.js`, a
service worker whose cache name follows the content hash of `index.html`. When the page is served
over http(s), it registers them: the game can be installed ("Add to Home screen" / "Install app")
and keeps working offline, every level included. From `file://` they are skipped, and
`index.html` on its own stays fully playable.

## Hosting (GitHub Pages)

`.github/workflows/ci.yml` runs the build check, unit tests and smoke test on every push and PR,
then on `master` publishes `index.html` and the PWA files to GitHub Pages. One-time setup: **Settings → Pages →
Build and deployment → Source: GitHub Actions**. Any other static host works too: upload `index.html`.

## Scope

In: hand-made level 0 plus endless seeded levels, DDA-traced walls, torch light with flicker and soft shadows, fog, seeded
procedural textures, mesh and audio, a hunting drone with sight/hearing (stealth with the torch), timer and best times, keyboard + mouse, touch and gamepad controls with grid collisions, adaptive resolution, FPS and size HUD.

Out for now: combat, inventory, WebGPU.
