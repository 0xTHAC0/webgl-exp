# Plain three.js meadow engine

Supersedes [0001](0001-seeded-gpu-procedural-meadow.md).

The meadow runs on a plain three.js engine. It replaces the earlier react-three-fiber renderer, which got close in places but never got the grass right.

The look comes down to two choices the earlier renderer didn't make:

- **Fixed pixel scale.** The scene is an orthographic, top-down camera at 100 px per world unit, so plants are the same size on every screen. A larger window shows more meadow, not bigger grass.
- **Opaque, depth-tested blades.** Each blade is a 5-segment ribbon that rises towards the camera (`z` grows with height) and bends along a quadratic curve. Its width is set per vertex, with no alpha blending and no fragment discard. MSAA keeps the edges clean, and the depth buffer sorts overlapping tufts, so blades read as crisp shards and not as a translucent haze.

The engine (`src/meadow/createMeadow.js`) is plain three.js, mounted from React. Layout is still seeded and deterministic (seed `20261116`). Everything is generated in code apart from one optional recorded sample, `public/meadow/scythe-draw.mp3`, which is played when the scythe is taken up and skipped silently when it's missing.
