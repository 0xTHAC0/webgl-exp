# WebGL Experiments

Each numbered directory is an independent, runnable WebGL experiment.

| Directory | Experiment | Run |
| --- | --- | --- |
| `01-meadow` | Interactive meadow | `cd 01-meadow && npm install && npm run dev` |

Add later experiments as `02-<name>/`, `03-<name>/`, and so on. Keep each experiment's package manifest, source, documentation, and generated output isolated in its own directory.

## 01-meadow

[Open Meadow](https://0xthac0.github.io/webgl-exp/) · [Read the technical walkthrough](https://0xthac0.github.io/writing/a-grass-blade-in-a-tuft)

A top-down meadow you can brush through, hold still to whirl into a vortex, click to scatter, and mow with a scythe. It runs through a 240-second day, from dawn to night.

### What changed

The earlier react-three-fiber rebuild has been replaced by a plain three.js engine, which fixes the grass. Blades are now opaque, depth-tested ribbons that rise towards the camera. The scene is drawn at a fixed 100 px per world unit, so blades stay the same size on every screen. Previously they were translucent strips scaled with the viewport. The new engine also adds flower heads that lose and regrow petals, cut-grass clippings, butterflies, dragonflies, bees and fireflies, weather, a vortex smear and synthesized audio. react-three-fiber and drei are removed, and three is upgraded to 0.187. See [ADR 0002](01-meadow/docs/adr/0002-plain-three-meadow-engine.md).

The **Blade tuning** panel (top right) is kept. It has live sliders for fullness, tip taper, width, curl and brightness, now driving the new grass shader, and its defaults give the original blade.

### Before vs after

| | Before | After |
| --- | --- | --- |
| Renderer | react-three-fiber and drei on three 0.170 | Plain three.js 0.187, mounted from React |
| Scale | View always 4 world units tall, so blades grew and shrank with the window | Fixed 100 px per world unit; same blade size on every screen |
| Grass blades | Translucent flat strips, alpha-blended, outline cut in the fragment shader (tapered twice), no depth sorting | Opaque ribbons that rise towards the camera, bend along a quadratic curve, width set per vertex, depth-tested, MSAA edges |
| Grass layout | Three fixed layers (60k fine, 14k tufts, 2.5k clover) plus three shadow passes | Seeded tufts of 4–16 blades (up to 55k), thinning towards the frame, scaled up when capped |
| Flowers | Flat, static billboards; ignored wind and the time of day | Stems and heads that sway with lagged wind, tilt, close at night, shed petals and regrow them |
| Pointer | Brush, vortex and release puff in the fields | The same, plus click bursts, petal knocking, scattering clippings and critters, and a swirl smear round a vortex |
| Scythe | An invisible cut path | A drawn scythe with spring-driven swing, strokes, side switching, clippings and sounds |
| Wildlife | Firefly positions computed but never drawn | Butterflies, dragonflies and bees with flight behaviour; fireflies that light the grass at night |
| Wind | One constant strength, slowly rotating | A weather loop (waves, lulls, a steady blow), calmer at night, stilled by a vortex |
| Day cycle | Manual only (the auto-cycle code was unused); switching mid-blend snapped | A 240 s day that runs on its own, eased blending, double tap locks a phase |
| Edge | Ragged procedural edge | Painted watercolour frame with a flower fringe leaning over it |
| Audio | One filtered noise bed | Layered synthesized wind, rustle, vortex hum, crickets and scythe sounds |
| Performance | Pixel ratio drop, then 72 % density; GPU resources leaked on every resize | Stepped adaptive quality, half rate when idle, paused offscreen, still frame for reduced motion, full cleanup |
| Blade tuning | Five sliders on the old shader | The same five sliders on the new shader; defaults leave blades unchanged |

### Algorithms

- [algorithms-brief.md](01-meadow/docs/algorithms-brief.md): a one-page tour with diagrams.
- [algorithms-detailed.md](01-meadow/docs/algorithms-detailed.md): every algorithm, formula and constant, with diagrams of the architecture, frame loop, data flow, state machines and audio graph.

### Layout

| File | Role |
| --- | --- |
| `src/meadow/createMeadow.js` | The engine, in plain three.js: layout, interaction fields, petals, clippings, scythe, critters, weather, day cycle, frame loop |
| `src/meadow/shaders.js` | All GLSL, as named exports |
| `src/meadow/audio.js` | Web Audio synthesis: wind beds, rustle, vortex hum, crickets, scythe sounds |
| `src/meadow/noise.js` | Seeded random, value noise and simplex noise for the CPU side |
| `src/meadow/frameMask.js` | The watercolour frame: an SVG mask whose alpha decides where plants grow |
| `src/meadow/clouds.js` | Cloud shadows drifting over the page |
| `src/App.jsx`, `src/components/Controls.jsx` | React shell: mounts the engine, phase dots, sound and scythe toggles |
| `src/components/BladeTuning.jsx` | The Blade tuning panel; calls the engine's `setBlades()` |

### Shaders

Interaction fields are half-float textures, updated each frame by full-screen passes (`QUAD_VERT`):

- `WIND_FRAG`: rolling or steady wind from simplex noise. Its alpha channel carries firefly light.
- `PUSH_FRAG`: pointer displacement, compiled twice. `MODE 0` is a spring that overshoots, and `MODE 1` is a slow field that takes its time to stand back up. It handles brushing, the vortex and bursts.
- `CUT_FRAG`: where the scythe has cut and how long until that patch grows back.

Scene:

- `GROUND_VERT` / `GROUND_FRAG`: soil, thatch and moss, masked by the frame.
- `GRASS_VERT` / `GRASS_FRAG`: instanced blades. They bend along a quadratic curve under wind and push, end square where cut, and are shaded from root to tip with a sheen where they're laid over. The `uBlade*` and `uTipTaper` uniforms are the Blade tuning controls.
- `STEM_VERT` / `STEM_FRAG`: flower stems.
- `FLOWER_VERT` / `FLOWER_FRAG`: daisy, buttercup, lavender, pink and clover heads, drawn procedurally. They tilt on their stems, close at night and shed petals. The same shaders draw their shadows.
- `PETAL_*`, `CLIPPING_*`, `CRITTER_*`, `SCYTHE_*`: CPU-simulated petals, clippings, butterflies, dragonflies, bees and fireflies, and the scythe (steel, wooden handle and grips, lit by the scene's sun).
- `SWIRL_FRAG`: a post pass that smears the picture round a held vortex.

Shared chunks: `FIELD_COMMON` samples the fields, `FLOWER_COMMON` places flower heads, `GRADE` applies day/night tint and firefly light, and `SCYTHE_SHAPE` is the blade outline, also used for cutting.
