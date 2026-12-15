# Meadow algorithms: detailed reference

How the meadow is built, laid out, simulated, drawn and controlled. Every formula and constant here is taken from the code. For a one-page tour, read [algorithms-brief.md](algorithms-brief.md) first.

Paths are relative to `01-meadow/src/`, and engine files are in `meadow/`. `dt` is the frame time in seconds, `t` is the scene clock, and `smoothstep`, `mix` and `fract` have their GLSL meanings.

## Contents

0. [Architecture and lifecycle](#0-architecture-and-lifecycle)
1. [World and frame loop](#1-world-and-frame-loop)
2. [Randomness and noise](#2-randomness-and-noise)
3. [The frame mask](#3-the-frame-mask)
4. [Layout: grass and flowers](#4-layout-grass-and-flowers)
5. [Interaction fields (GPU)](#5-interaction-fields-gpu)
6. [Grass blades](#6-grass-blades)
7. [Flowers](#7-flowers)
8. [Ground](#8-ground)
9. [Pointer: brush, vortex, bursts](#9-pointer-brush-vortex-bursts)
10. [Petals](#10-petals)
11. [Clippings](#11-clippings)
12. [The scythe](#12-the-scythe)
13. [Critters and fireflies](#13-critters-and-fireflies)
14. [Weather](#14-weather)
15. [Day cycle and colour grading](#15-day-cycle-and-colour-grading)
16. [Render passes](#16-render-passes)
17. [Performance](#17-performance)
18. [Audio](#18-audio)
19. [Cloud shadows](#19-cloud-shadows)
20. [Page shell and controls](#20-page-shell-and-controls)
21. [Seeds and shareable links](#21-seeds-and-shareable-links)
22. [Seasons](#22-seasons)
23. [Tools: gust and water](#23-tools-gust-and-water)
24. [Other ways in: keyboard, camera, hands](#24-other-ways-in-keyboard-camera-hands)
25. [Posters](#25-posters)
26. [Tests and CI](#26-tests-and-ci)

---

## 0. Architecture and lifecycle

```mermaid
flowchart TB
  subgraph React["React shell"]
    App["App.jsx<br/>status, phase, tool, blades,<br/>seed, season, camera"]
    Controls["Controls.jsx<br/>phase dots, sound,<br/>camera, 4 tools"]
    Tuning["BladeTuning.jsx<br/>seasons, presets, 5 sliders,<br/>seed, share, poster"]
    Hud["CameraHud.jsx<br/>preview, finger read"]
    Debug["DebugOverlay.jsx<br/>?debug only"]
  end
  subgraph Page["Page helpers"]
    Mask["frameMask.js<br/>SVG to canvas mask"]
    Clouds["clouds.js<br/>DOM cloud shadows"]
    Url["urlState.js<br/>query string ↔ state"]
  end
  subgraph Input["Ways in"]
    Key["keyboardPointer.js<br/>arrow-key cursor"]
    Cam["camera.js<br/>frame-difference motion"]
    Ges["gestures.js<br/>MediaPipe hand landmarks"]
  end
  subgraph Engine["createMeadow.js"]
    Layout["Layout<br/>tufts, flowers"]
    Fields["GPU fields<br/>wind, spring, slow, cut"]
    Sims["CPU sims<br/>petals, clippings, critters,<br/>scythe, weather, day"]
    Render["Render passes"]
  end
  Settings["settings.js<br/>phases, blades, seasons,<br/>tools, gestures, seed"]
  Shaders["shaders.js<br/>25 GLSL programs"]
  Noise["noise.js"]
  Audio["audio.js<br/>Web Audio synth"]
  Three["three.js r187<br/>WebGLRenderer"]

  App --> Controls
  App --> Tuning
  App --> Hud
  App --> Debug
  App -- "createMeadow()" --> Engine
  App --> Mask
  App --> Clouds
  App <--> Url
  Mask -- "setMask(canvas)" --> Engine
  Controls -- "setPhase / setTool / setSound" --> Engine
  Tuning -- "setBlades / setSeed / setSeason" --> Engine
  Key -- "setKeyPointer" --> App
  Cam -- "setMotion" --> App
  Cam -- "video element" --> Ges
  Ges -- "setTool / setFrozen / nextPhase" --> App
  Engine -- "onPhase(index, locked)" --> App
  Engine -- "stats()" --> Debug
  Engine -- "--cloud CSS var" --> Clouds
  Settings --> App
  Settings --> Url
  Settings --> Engine
  Settings --> Ges
  Layout --> Noise
  Sims --> Noise
  Fields --> Shaders
  Render --> Shaders
  Sims --> Audio
  Render --> Three
```

`settings.js` holds the plain numbers — the phases, the blade range and presets, the seasons, the tool names, the gesture table and the default seed — with no three.js in it, so the UI, the URL state and the tests read exactly the numbers the engine runs on.

### Engine API

`createMeadow(container, canvas, { framed, onPhase, seed, season })` returns `null` without WebGL, in which case the page shows a static fallback. Otherwise it returns:

| Method | Effect |
| --- | --- |
| `setMask(canvas)` | Uses the frame's alpha for placement and the ground; uploads it as `uMask`; lays the meadow out again |
| `setPhase(index, lock)` | Jumps the day to that phase; `lock` stops the clock |
| `setTool(name)` | Picks up one of `TOOLS` — `'hand'`, `'scythe'`, `'gust'` or `'water'` (§23). `true`/`false` still mean the scythe and the hand. Returns the tool held |
| `getTool()` | The tool held right now |
| `setSound(on)` | Creates the audio graph on first use (it needs a user gesture); returns `false` without Web Audio |
| `setBlades(settings)` | Live blade tuning (§6); missing keys go back to `DEFAULT_BLADES` |
| `setSeed(value)` / `getSeed()` | Grow a different meadow (§21). Takes a number or a word; returns the seed used |
| `setSeason(index)` / `getSeason()` | Move through the year (§22); re-lays the flowers, since how many come up is decided when they're placed |
| `setFrozen(on)` | Stops the clock. Nothing advances — day, weather, grass, critters, petals in mid-air — but the meadow carries on being drawn |
| `setKeyPointer(sample)` | Drive the meadow from the arrow-key cursor, or `null` when the keyboard lets go (§24) |
| `setMotion(sample)` | Feed it movement the camera saw, or `null` to stop listening (§24) |
| `poster(scale)` | A PNG data URL of the meadow as it stands, rendered large (§25) |
| `stats()` | A read-only snapshot of everything the engine is already keeping: frame time, counts, wind, tool, season, phase, motion, keyboard (§26) |
| `dispose()` | Stops the loop and observers, removes listeners, closes audio, frees every geometry, material, target and texture |

The engine also listens for a window `themechange` event (`detail: 'dark'` jumps to night, anything else to midday) and for WebGL context loss and restore.

### Lifecycle

```mermaid
sequenceDiagram
  participant App as App.jsx
  participant Eng as Engine
  participant Mask as frameMask
  participant RO as ResizeObserver
  App->>Eng: createMeadow(container, canvas)
  Eng->>Eng: spawn critters, build overlay, snap phase, size camera
  Eng->>Eng: start frame loop if visible
  App->>Mask: watchFrameMask(container)
  Mask-->>Eng: setMask(canvas) after SVG decodes
  Eng->>Eng: buildLayout() with seed 20261116
  loop every resize
    RO->>Eng: resize camera and fields, re-render
    Mask-->>Eng: new mask after 180 ms debounce
    Eng->>Eng: buildLayout() again
  end
  App->>Eng: dispose() on unmount
```

A framed meadow waits for its mask before laying out plants, because the mask decides where they grow. An unframed meadow rebuilds on its own, 220 ms after the last resize.

## 1. World and frame loop

**Units.** An orthographic camera looks straight down the `−z` axis. One world unit is **100 CSS pixels**, so the view is `viewW = width/100` by `viewH = height/100` units, centred on the origin. Plants are the same size on every screen: a bigger window shows more meadow, not bigger grass. Height is `+z`, towards the camera. Opaque geometry is depth-tested, so taller things cover shorter ones.

**Rectangles.**
- `fieldRect` is the view plus a 0.3-unit margin on each side. The interaction textures cover this area.
- `frameRect` is the painted frame. The canvas overhangs its container by `--pad` (48 px, or 28 px on narrow screens), so flowers can lean out over the frame edge. `frameRect` is the view inset by that pad.

**Frame order** (`frame()` in `createMeadow.js`):

```
dt = clamp(elapsed / 1000, 1/240, 1/24)
t += dt
updatePhase        day cycle, colour uniforms
updateInteraction  pointer, vortex, scythe, petal knocking, weather, GPU field passes
updatePetals       CPU particles
updateClippings    CPU particles
updateCritters     CPU agents, firefly lights
render             main scene (+ optional swirl post pass), then overlay
```

```mermaid
flowchart LR
  RAF["requestAnimationFrame"] --> Idle{"idle 30 s<br/>and no vortex?"}
  Idle -- "skip every other frame" --> RAF
  Idle -- no --> DT["dt = clamp(elapsed, 1/240, 1/24)"]
  DT --> Phase["updatePhase"]
  Phase --> Inter["updateInteraction<br/>pointer, vortex, scythe,<br/>knock petals, weather,<br/>GPU field passes"]
  Inter --> Pet["updatePetals"]
  Pet --> Clip["updateClippings"]
  Clip --> Crit["updateCritters"]
  Crit --> Draw["render"]
  Draw --> Q["adaptive quality check"]
  Q --> RAF
```

The clock starts at `t = 14`, so the noise fields begin in a settled state.

## 2. Randomness and noise

| Function | File | Math | Used for |
| --- | --- | --- | --- |
| `seededRandom(seed)` | `noise.js` | **Mulberry32**: `state += 0x6D2B79F5`; `x = imul(x ^ x>>>15, x\|1)`; `x ^= x + imul(x ^ x>>>7, x\|61)`; return `(x ^ x>>>14) / 2³²` | All layout. The seed is `20261116` unless a link or the panel asks for another (§21), so the same seed always grows the same meadow |
| `hash3(x, y, seed)` | `noise.js` | `h = x·374761393 ^ y·668265263 ^ seed·2246822519` (xxHash32 primes), then `h = imul(h ^ h>>>13, 1274126177)`, return `(h ^ h>>>16) / 2³²` | Values at the grid points for value noise |
| `valueNoise(x, y, seed)` | `noise.js` | Bilinear blend of the four corner hashes, with fade `f²(3 − 2f)` | Grass hue drift |
| `fbm(x, y, seed)` | `noise.js` | `0.65·n(p) + 0.35·n(2.3p, seed + 7)` | Tuft density, flower drifts, clipping density |
| `simplex(x, y)` | `noise.js` | 2D simplex, a mirror of `snoise` below | Wind read on the CPU |
| `snoise(vec2)` | `WIND_FRAG` | 2D simplex (Ashima / Gustavson "webgl-noise") | The wind field |
| `hash`, `vnoise` | `GROUND_FRAG`, `SCYTHE_FRAG` | `fract(sin(dot(p, (127.1, 311.7))) · 43758.5453)`, smooth-faded value noise | Soil and litter; wood grain |
| `hash1`, `hash2` | `FLOWER_FRAG` | `fract(sin(n·78.233)·43758.5453)` and the 2D form above | Per-petal jitter, petal regrowth order, daisy seeds |
| `feTurbulence` | `frameMask.js` | The browser's SVG fractal Perlin noise | Frame warp, mottle and grain |

### 2D simplex noise

`snoise` (GPU) and `simplex` (CPU) are the same algorithm. They're kept identical so CPU particles feel the wind the GPU draws.

1. **Skew:** `s = (x + y)·F₂`, with `F₂ = (√3 − 1)/2 ≈ 0.366025`. Then `i = ⌊x + s⌋`, `j = ⌊y + s⌋`.
2. **Unskew:** `t = (i + j)·G₂`, with `G₂ = (3 − √3)/6 ≈ 0.211325`. Then `x₀ = x − i + t`, `y₀ = y − j + t`.
3. **Triangle:** `i₁ = (x₀ > y₀)` and `j₁ = 1 − i₁`. The corner offsets are `(x₀, y₀)`, `(x₀ − i₁ + G₂, y₀ − j₁ + G₂)` and `(x₀ − 1 + 2G₂, y₀ − 1 + 2G₂)`.
4. **Hash:** `mod289(x) = x − ⌊x/289⌋·289` and `permute(x) = mod289((34x + 1)·x)`. Each corner gets `permute(permute(j + …) + i + …)`.
5. **Gradient:** `g = 2·fract(p/41) − 1`, `h = |g| − 0.5`, `a₀ = g − ⌊g + 0.5⌋`. The gradient is `(a₀, h)`, scaled by the quick inverse-square-root approximation `1.79284291400159 − 0.85373472095314·(a₀² + h²)`.
6. **Falloff:** each corner contributes `max(0.5 − |d|², 0)⁴ · (a₀·dx + h·dy)`.
7. **Output:** `130 · Σ`, roughly in `[−1, 1]`.

## 3. The frame mask

`frameMask.js` builds an SVG the size of the container, with `n = min(1, minSide/760)`:

1. A white rounded rectangle, inset `38n`, with corner radius `44n`.
2. **Warp:** fractal noise (base frequency `0.0035 × 0.0055`, 3 octaves, seed 21) drives a displacement map of scale `36n`.
3. **Wash:** Gaussian blur, σ = `7·max(n, 0.6)`.
4. **Bloom:** fractal noise (frequency 0.018, 4 octaves) moved into the alpha channel. `mottled = wash + 0.5·bloom − 0.25`.
5. **Grain:** fractal noise (frequency 0.9, 2 octaves). `painted = mottled + 0.14·grain − 0.07`.
6. **Threshold:** `alpha' = 6.5·alpha − 2.6`, which turns the soft wash back into a painted edge.

```mermaid
flowchart LR
  R["rounded rect<br/>inset 38n"] --> W["displace<br/>slow noise, 36n"]
  W --> B["blur<br/>7 max(n, 0.6)"]
  B --> M["mottle<br/>+ 0.5 bloom - 0.25"]
  M --> G["grain<br/>+ 0.14 grain - 0.07"]
  G --> T["threshold<br/>6.5a - 2.6"]
  T --> C["canvas"]
  C --> MA["maskAt: placement"]
  C --> UM["uMask: ground shader"]
  T --> CSS["CSS mask on fallback"]
```

The SVG is decoded into a canvas. Its pixels become `maskAt(x, y)`, a nearest-pixel alpha lookup (0 outside the frame, 1 with no mask), which decides where plants grow. The same canvas is uploaded as `uMask` for the ground shader. The engine re-lays the meadow every time a new mask arrives, for example after a resize.

## 4. Layout: grass and flowers

`buildLayout()` runs on every mask or size change. It's fully seeded.

**Area.** `area = frameRect.w·frameRect.h` (or the view span without a frame). The layout span is the view plus 0.4 units.

```mermaid
flowchart TD
  P["random point in span"] --> M{"mask high enough?"}
  M -- no --> P
  M -- yes --> D{"density noise<br/>accepts?"}
  D -- no --> P
  D -- yes --> T["tuft: 4 to 16 blades<br/>shared height, tone, hue"]
  T --> B["blades fanned round the centre<br/>roots spread over a disc"]
  B --> F{"blade budget left?"}
  F -- yes --> P
  F -- no --> FL["flowers per type in drifts,<br/>then the edge fringe"]
```

### Grass tufts

```
wanted     = area · 265                        blades per unit²
bladeCount = min(maxBlades, wanted)            maxBlades: 55 000, or 18 000 on coarse pointers
bladeScale = min(1.7, √(wanted / bladeCount))  fewer blades → each one bigger
```

Rejection sampling, with up to `40 × bladeCount` attempts:

1. Pick a random point. Reject it unless `maskAt ≥ 0.42 + 0.2·r`, which thins the grass towards the frame edge.
2. `density = fbm(0.33x + 40, 0.33y + 40, 3)`. Reject unless `r ≤ 0.34 + 0.66·smoothstep(0.2, 0.56, density)`.
3. Make a tuft of `round(4 + 6r + 6·density)` blades. They share:
   - height `(0.25 + 0.3d)·(0.75 + 0.5r)·bladeScale`, ×1.25 near the frame edge (`mask < 0.9`)
   - tone `0.6r + 0.4d`
   - hue `0.6·valueNoise(0.5p, 11) + 0.25r`
   - radius `(0.02 + 0.05r)·bladeScale`
4. Blade `b` faces `spin + τ·b/blades ± 0.45`. Its root sits at `radius·√r` from the centre, which spreads roots evenly over a disc.

| Per-blade attribute | Value |
| --- | --- |
| length | `height·(0.55 + 0.65r)` |
| lean (resting tilt) | `0.32 + 0.5r` |
| half width | `(0.013 + 0.013r)·bladeScale·(0.8 + 0.5d)` |
| hue | tuft hue `± 0.15`, capped at 1 |
| flex | `0.6 + 0.65r` |
| phase | `r` |
| floppiness (spring ↔ slow mix) | `0.9r² + 0.05` |

### Flowers

Densities per unit² for daisy, buttercup, lavender, pink and clover: `[1.15, 1.5, 0.75, 0.28, 4.2]`, ×0.8 on coarse pointers and × the season's `flowers` (§22). Each type keeps to its own drifts:

```
drift = fbm(0.24x + 19·type, 0.24y − 13·type, 20 + type)
accept when maskAt ≥ 0.5 and r ≤ 0.04 + 0.96·smoothstep(0.42, 0.7, drift)    (up to 60 tries per flower)
```

| Type | Height | Head radius | Flex |
| --- | --- | --- | --- |
| daisy (13–21 petals) | 0.36–0.62 | 0.082–0.127 | 0.55–0.95 |
| buttercup | 0.28–0.52 | 0.048–0.074 | 0.7–1.2 |
| lavender | 0.40–0.64 | 0.070–0.105 | 0.95–1.45 |
| pink | 0.34–0.58 | 0.088–0.128 | 0.7–1.2 |
| clover | 0.07–0.18 | 0.070–0.120 | 0.25–0.45 |

Sizes are multiplied by `min(1.35, bladeScale)`.

**Edge fringe.** With a mask, `round(perimeter·0.75)` extra flowers are placed where `0.4 ≤ mask ≤ 0.93`. Their outward direction is the negative mask gradient, by central difference with step 0.12. They lean outward by `0.28–0.5 × height` and are ×1.3 bigger: 50 % daisy, 22 % pink, 16 % buttercup, 12 % lavender.

## 5. Interaction fields (GPU)

These are half-float RGBA render targets covering `fieldRect`, stepped every frame by full-screen passes (`QUAD_VERT`). The time-stepped fields keep two textures and swap them each frame.

| Field | Size | Channels | Pass |
| --- | --- | --- | --- |
| wind | 128² | push.xy, gust, firefly light | `WIND_FRAG` |
| spring | 256² ×2 | displacement.xy, velocity.xy | `PUSH_FRAG`, `MODE 0` |
| slow | 256² ×2 | displacement.xy | `PUSH_FRAG`, `MODE 1` |
| cut | 256² ×2 | cut amount, seconds until regrowth | `CUT_FRAG` |

```mermaid
flowchart LR
  subgraph CPU
    Ptr["pointer path, velocity,<br/>vortex, burst"]
    Wea["weather: direction,<br/>strength, bands"]
    Fly["firefly positions"]
    Sc["scythe poses"]
  end
  Wea --> WP["WIND_FRAG"]
  Fly --> WP
  Ptr --> SP["PUSH_FRAG MODE 0"]
  Ptr --> LP["PUSH_FRAG MODE 1"]
  Sc --> CP["CUT_FRAG"]
  WP --> WT[("wind 128²")]
  SP --> ST[("spring 256² x2")]
  LP --> LT[("slow 256² x2")]
  CP --> CT[("cut 256² x2")]
  ST -. previous frame .-> SP
  LT -. previous frame .-> LP
  CT -. previous frame .-> CP
  WT --> Plants["grass, stems, flowers"]
  ST --> Plants
  LT --> Plants
  CT --> Plants
```

### Wind (`windField`)

The coordinates are measured along the wind direction `d = uAir.xy` and across it, `n = (−d.y, d.x)`:

```
broad  = snoise(along·0.16 − 0.34t,         across·0.06 + 0.02t)          long bands moving with the wind
mid    = snoise(along·0.42 − 0.8t + 17.3,   across·0.2 − 0.05t + 17.3)    a faster layer breaking them up
waves  = smoothstep(−0.25, 0.75, 0.75·broad + 0.35·mid)
steady = 0.72 + 0.18·mid
s      = strength · (0.1 + 0.9·mix(steady, waves, bands))
turb   = snoise(0.8p + (0.5t, −0.37t))
wind   = (d·s + n·turb·0.22·(0.35 + s),  s)
alpha  = Σ fireflies brightnessᵢ · exp(−2.6·|p − pᵢ|²)                   only when night ≥ 0.3
```

`bands = 1` gives rolling waves, and `bands → 0` gives one steady blow.

**Wind lag.** Flowers read `windAt(p, lag)`, which samples at `p + uWindLag·lag`, where `uWindLag = d·2.1`. Because the pattern travels downstream, sampling upstream gives the wind as it was a moment ago. Each flower's lag is `0.3 + 0.25·phase` seconds, so heads trail the grass slightly.

### Push target (`target(p)`)

`A → B` is the pointer's path this frame, `R = 0.95` is the brush radius, and `VR` is the vortex radius.

```
h      = clamp(dot(p − A, B − A) / |B − A|², 0, 1)       closest point on the segment
r      = |p − (A + (B − A)·h)|,  f = exp(−r²/R²)
drag   = unit(vel) · min(|vel|, 7)
brush  = (radial·0.34·f·smoothstep(0, 0.3R, r) + drag·0.075·f) · (1 − vortex)

rv     = |p − B|,  fv = exp(−rv²/VR²) · smoothstep(0, 0.22, rv)
swirl  = (perp(r̂)·0.62 − r̂·0.7) · fv · vortex            combed round, drawn in

ring   = ringRadius · (1.25 − fresh)
puff   = r̂ₚ · push · fresh · exp(−((rₚ − ring)/0.5)²)       a ring running outwards

T      = (brush + swirl) · strength + puff
```

`strength = brush ease × (0.5 while the scythe is out, otherwise 1)`.

### MODE 0: spring field

A damped spring towards `T`, coupled to its four neighbours three texels away, so a push spreads and ripples:

```
around = average of the 4 neighbours
acc    = 62·(T − s) − 6.2·v + 150·(around − s)
v     += acc·dt
s     += v·dt                     semi-implicit Euler
```

### MODE 1: slow field

An exponential approach that's fast going down and slow coming up:

```
rate = |T| > |s| ? 11 : 0.85
s   += (T − s)·(1 − e^(−rate·dt))
```

### Cut field

```
wait = max(0, wait − dt)
if wait ≤ 0:  cut −= dt·(0.006 + 0.085·cut)                      faster regrowth while long
if uWater.w > 0:                                                 the watering can, §23
  soaked = smoothstep(1, 0.15, |p − uWater.xy| / uWater.z) · uWater.w
  wait  = max(0, wait − dt·14·soaked)                            the 8 s wait runs out 14× faster
  if wait ≤ 0: cut = max(0, cut − dt·0.85·soaked)                and the stubble comes back in seconds
if scything:
  f    = max over 8 poses interpolated A→B of smoothstep(0.06, −0.01, bladeShape(local))
  cut  = max(cut, 0.85·f)
  if f > 0.3: wait = 8                                            8 s before regrowth starts
```

The cut pass only runs until 48 s after the last cut (`REGROW_SECONDS + 6`).

## 6. Grass blades

The geometry is a ribbon of five segments: `x` is the side (±1) and `y = t` runs 0 (root) to 1 (tip). There's one instance per blade.

### Vertex (`GRASS_VERT`)

```
stub   = cut / 0.85
L      = length · (1 − 0.85·stub·(0.94 + 0.12·fract(13.7·phase)))      a stub about a sixth long
rest   = dir · lean · L

flutter = sin(t·(2 + 2.8·phase) + 40·phase)
wv      = w.xy·L·0.62·flex + perp(w.xy)·flutter·0.06·L·(0.4 + gust)
push    = mix(spring, slow, floppiness) · (0.7 + 0.6·flex) · (1 − 0.5·stub)
tip     = rest + wv·(1 − 0.6·min(1, 1.6·|push|)) + push                a pressed blade catches less wind
tip     = tip · min(1, 0.97L / |tip|)
up      = √(1 − |tip|² / L²)                                           keeps the blade's length roughly constant

c(t)    = rest·t + (tip − rest)·t²                                     the root stays put; the bend grows to the tip
tangent = rest + 2t·(tip − rest)

width   = halfWidth · W · (0.55 + 0.45·smoothstep(0, 0.3, t)) · (1 − t^F · T · (1 − 0.75·stub))
curl    = C · (fract(23.17·phase) − 0.5) · 0.3 · sin(πt) · (0.25 + 0.75t) · L
xy      = root + c(t) + n̂ · (side·width + curl)
z       = L·up·t·(1 − 0.25t) + 0.012·phase

sheen   = clamp(1.1·|tip − rest| / L, 0, 1) · (0.55 + 0.45·dot(n̂tangent, light))
glow    = windAlpha · (0.35 + 0.65t)
dry     = step(0.965, fract(7.31·phase))                               about 3.5 % of blades are dry
```

| Slider | Uniform | Range | Default |
| --- | --- | --- | --- |
| Width | `uBladeWidth` | 0.55–1.65 | 1 |
| Fullness | `uBladeFullness` (the exponent `F`) | 1.2–5 | 2.4 |
| Tip taper | `uTipTaper` | 0.4–1 | 1 |
| Curl | `uBladeCurl` | 0–1.8 | 0 |
| Brightness | `uBladeBrightness` (fragment) | 0.65–1.45 | 1 |

`W, F, T, C` are the Blade tuning uniforms (`uBladeWidth`, `uBladeFullness`, `uTipTaper`, `uBladeCurl`). Their defaults are `1, 2.4, 1, 0`, which reproduce the untuned blade. A cut blade ends square: the `(1 − 0.75·stub)` term stops the tip closing to a point.

### Fragment (`GRASS_FRAG`)

```
col  = mix(root (0.035, 0.095, 0.03), mid (0.13, 0.33, 0.075), smoothstep(0, 0.5, t))
col  = mix(col, tip (0.46, 0.67, 0.2), smoothstep(0.45, 1, t))
col  = mix(col·(0.72, 0.98, 0.95), col·(1.22, 1.06, 0.62), hue)        blue-green ↔ yellow-green
col *= 0.74 + 0.5·tuftTone
col  = mix(col, straw·(0.35 + 0.65t), 0.85·dry)                        per-blade dryness
col *= 0.86 + 0.14·smoothstep(0, 0.5, |side|)                          darker midrib
col += (0.1, 0.13, 0.035) · sheen · smoothstep(0.15, 1, t)
col  = mix(col, straw, 0.8·smoothstep(0.6, 1, cut)·smoothstep(0.5, 1, t))   pale fresh-cut ends
if uDry > 0:                                                           the season, §22
  s  = uDry·smoothstep(0.1, 0.75, t)·(0.55 + 0.75·tuftTone)            from the tips down, unevenly per tuft
  col = mix(col, (0.62, 0.52, 0.29)·(0.7 + 0.5t), clamp(s, 0, 0.95))
col *= mix(0.66, 1, cloud) · brightness                                cloud shadow, then Blade tuning
out  = lit(col, glow), alpha 1
```

Blades are **opaque**: no blending and no discard. MSAA smooths their edges and the depth buffer sorts overlapping tufts, which is why they read as crisp shards.

## 7. Flowers

### Head position (`headOffset`, shared by stems and heads)

```
h     = height · (1 − 1.05·cut)                         clover lies under the blade: cut = 0
push  = mix(spring, slow, 0.35 + 0.5·phase) · (0.7 + 0.7·flex)
bob   = sin(t·(1.2 + 1.1·phase) + 31·phase)
o     = lean + w.xy·h·0.4·flex + perp(w.xy)·bob·0.07h + push
o     = o · min(1, 0.92h / |o|)
```

**Stem** (`STEM_VERT`): `xy = root + o·t²`, `z = h·√(1 − |o|²/h²)·t`, width `0.011 + 0.05·radius` (clover has none). The colour runs from `(0.06, 0.15, 0.045)` to `(0.24, 0.43, 0.13)` up the stem.

**Head** (`FLOWER_VERT`):

```
shown = smoothstep(0.3, 0.06, cut)                                  no head until the stem has mostly regrown
tilt  = clamp(|o| / h, 0, 0.92)
angle = rotation + 0.22·sin(t·(0.7 + 0.6·phase) + 20·phase)·(0.3 + gust) + 1.4·dot(o, (0.7, −0.7))
close = 1 − 0.42·night                                              daisies, buttercups and pinks close at night
q     = rotate(quad, angle) · radius · close · shown
q    −= ô · dot(q, ô) · (1 − √(1 − 0.72·tilt²))                     foreshortened along the lean
z     = h·√(1 − tilt²) + 0.02
```

**Shadow pass:** `xy = root + o + 1.25q − light·(0.05 + 0.22z)·shadowLen`, and `z` is lowered so the shadow lands on the grass. Alpha is `smoothstep(0.95, 0.25, r) · (0.16 for clover, else 0.34) · shadowStrength`, reduced for heads leaning out over the frame edge.

### Petal shapes (`FLOWER_FRAG`)

Heads are drawn in polar coordinates `(r, a)` on a quad:

```
petals(r, a, n, len, round, slit):
  k    = a·n / τ,  idx = ⌊k⌋,  p = |fract(k) − 0.5|·2              p: 0 at the petal's midline, 1 at the gap
  jit  = hash1(idx + 57·seed)
  l    = len · (0.9 + 0.1·jit + wobble·sin(t·(5 + 4·jit) + 2.1·idx + 30·seed)) · regrown(idx)
  edge = l · (1 − round·p³)
  cov  = smoothstep(edge, edge − 0.07, r) · (1 − notch(p > slit, r > 0.26..0.4))
```

- **Daisy:** n = 13–21 narrow petals, `(0.95, 0.3, 0.74)`, around a yellow disc (`r < 0.31`) with a seed pattern from `hash2(⌊16·uv⌋)`.
- **Buttercup:** five broad, glossy petals `(0.97, 0.42, 0.9)` and a green-gold centre.
- **Lavender:** seven florets (six in a ring at radius ≈0.56, one in the middle). Each floret is a four-lobed blob, `edge·(0.74 + 0.26·cos 4a)`.
- **Pink:** five notched petals `(0.99, 0.5, 0.93)`, deeper colour towards the eye.
- **Clover:** three leaflets `(0.98, 0.6, 0.94)`, each with a pale chevron.

**Petal loss:** `regrown(idx) = smoothstep(gone − 0.1, gone, hash1(1.7·idx + 23·seed))`, where `gone = 1.1 × share knocked off`. Each petal has a fixed place in the order, so the same petals fall first and grow back last. **Wobble** is `0.012 + min(0.12, 0.3·|push|) + 0.03·gust`. Tilted heads darken by `1 − 0.18·tilt`.

The heads use `alphaToCoverage` with custom blending (`One`/`Zero`), so they're drawn solid with soft MSAA edges and need no sorting.

## 8. Ground

`GROUND_FRAG` is drawn first, with no blending, and outputs premultiplied alpha:

```
n      = 0.6·vnoise(2.3p) + 0.4·vnoise(9p)
litter = smoothstep(0.62, 0.8, vnoise(14p + 31))
col    = mix((0.03, 0.06, 0.025), (0.075, 0.1, 0.04), n)
col    = mix(col, (0.16, 0.14, 0.07), 0.5·litter)                        thatch and leaf litter
col    = mix(col, moss (0.07, 0.17, 0.05), 0.7·smoothstep(0.45, 0.75, vnoise(5p + 9)))
m      = mask(p);  discard if m < 0.004
col   *= 0.5 + 0.5·smoothstep(0.25, 1, m)                                pigment pools towards the edge
out    = (grade(col)·m, m)
```

## 9. Pointer: brush, vortex, bursts

```
pointer   = ((clientX − left)/width − 0.5)·viewW,  (0.5 − (clientY − top)/height)·viewH
vel      += ((pointer − last)/dt − vel) · 0.3                  smoothed velocity
brush    += (inside − brush) · (1 − e^(−dt·(inside ? 14 : 5)))
```

```mermaid
stateDiagram-v2
  [*] --> Outside
  Outside --> Brushing: pointer enters
  Brushing --> Outside: pointer leaves
  Brushing --> Held: pointer down
  Held --> Held: moves more than 0.3, timer resets
  Held --> Vortex: still for 0.4 s
  Held --> Tapped: up within 400 ms, moved under 0.3
  Held --> Brushing: up later
  Vortex --> ReleaseBurst: up with vortex over 0.3
  Tapped --> Brushing: burst 2, 0.75, 4 and knock petals
  ReleaseBurst --> Brushing: burst VR, 0.5, 6
```

- **Vortex:** start when the pointer has been held down within 0.3 units of one spot for 0.4 s. It eases with `vortex += (on − vortex)·(1 − e^(−dt·(on ? 3 : 6)))`. The radius grows from 1.1 to `max(1.7, 0.3·min(viewW, viewH))` over 3 s (smoothstep).
- **Release burst:** letting go with `vortex > 0.3` calls `burst(VR, 0.5, 6)`.
- **Click burst:** a press shorter than 400 ms that moved less than 0.3 units calls `burst(2, 0.75, 4)`. It also knocks `0.4·(1 − d/1.2)` of the petals off every flower within 1.2 units.
- **`burst(ring, push, impulse)`** starts the ring in the push field (its freshness decays at 1.6/s) and pushes nearby particles outward:
  - petals: `impulse·(0.6–1.2)`, relaunched by resetting their age to 0.2
  - clippings: `impulse·(0.35–0.7)·(1 − 0.5d/r)`, plus lift and spin
  - critters: `impulse`, then they flee 3 units

## 10. Petals

Petals are CPU particles in a ring buffer: 420 maximum, 210 on coarse pointers.

```mermaid
stateDiagram-v2
  state "On the head" as Head
  state "In the air" as Air
  state "On the ground" as Ground
  [*] --> Head
  Head --> Air: knocked off, debt reaches 1
  Air --> Air: wind, or swirled by a vortex
  Air --> Ground: after 60 % of life
  Ground --> Air: burst relaunches it
  Ground --> [*]: fades over the last 1.4 s
  Head --> Head: regrows 5 s after the last hit
```

### Knocking petals off (`knockPetals`)

```
share = amount / petalScale            petalScale = headRadius/0.1, or 0.8 for lavender
brush (limited): reset the budget after 0.35 s without contact
                 share ≤ 0.95/(2 for buttercup and lavender, else 3) − taken
gone' = min(limited ? 0.94 : 1, gone + share)                          a brush never strips a head bare
debt += (gone' − gone)·9                                               about 9 petals fly per full head
while debt ≥ 1: spawn one petal at the head, velocity = carried·(0.4 or 0.6) + random 0.3–1.2
```

| Trigger | Amount |
| --- | --- |
| fast pointer (`speed > 1.2`, within 0.5) | `speed·dt·0.75·clamp(speed/4, 0.5, 1.6)·nearness`, limited |
| vortex (`> 0.5`, within `1.05·VR`) | `0.6·dt·vortex·(0.55 + 0.45·nearness)`, flying tangentially |
| click (within 1.2) | `0.4·(1 − d/1.2)`, limited |
| scythe | the whole head |

**Regrowth:** starting 5 s after the last hit, `gone −= 0.07·dt` (about 14 s for a full head). Scythed heads wait an extra 16 s, until the stem has grown back.

### Flight

```
life = 4.5–8 s,  flight = 0.6·life
vortex: steer to tangent·(2.4 + 3.6(1 − d/R))·vortex + radial·(d > 0.22 ? −1.5 : 0.8),  k = 1 − e^(−5dt)
air:    v = v·e^(−1.8dt) + windDir·gust·1.8·dt
ground: v = 0
aloft   = smoothstep(0, 0.25, age) · (1 − smoothstep(0.75·flight, flight, age))
angle   = τ·seed + spin·min(age, flight)
faceOn  = 1 − aloft·(1 − |cos(1.7·spin·flown + 9·seed)|)               tumbling: it flips edge-on
opacity = smoothstep(0, 0.08, age) · (1 − smoothstep(life − 1.4, life, age))
```

## 11. Clippings

Clippings are CPU particles: 3000 maximum, 1200 on coarse pointers. They're spawned by the scythe (see §12). Each cut cell yields a piece with probability `0.35 + 0.65·density`, and 30 % of those give two.

| Spawn value | Range |
| --- | --- |
| velocity | stroke direction × 0.4–1.7, ± 0.4 sideways |
| angle | stroke heading ± 0.8 |
| lift / lift speed | 0.04 / 0.6–1.4 |
| life | 41–44 s |
| length × half width | 0.07–0.16 × 0.011–0.019 |
| weight | 0.7–1.3 |

### Physics

```mermaid
stateDiagram-v2
  state "Airborne" as Air
  state "On the ground" as Ground
  [*] --> Air: thrown by the scythe
  Air --> Ground: lands, bounces if falling fast
  Ground --> Ground: rolled by a steady blow
  Ground --> Air: flipped up by wind, a burst or a vortex
  Air --> Air: swirled by a vortex
  Ground --> [*]: dries to hay, fades after 41 to 44 s
```

```
vortex (d < 1.1·VR): swirl (2.2 + 3.4(1 − d/R))·vortex, pull d > 0.25 ? −1.4 : 0.7,
                     lift → 0.55 + 0.25·seed, spin → ±8·vortex, life held
airborne:            vlift −= 6·dt;  v = v·e^(−1.2dt) + windDir·gust·1.2·dt
on the ground:       roll = max(0, gust·(1 − bands)·1.15 − 0.3·weight)     only a steady blow rolls them
                     v = v·e^(−4dt) + windDir·roll·2.4·dt
                     flip up with probability 0.8·roll·dt when roll > 0.15
brushed (< 0.32):    v → 0.35·pointerVel
landing:             if vlift < −1.2 bounce with −0.2·vlift, else stop; spin halves
```

**Gust grid:** reading wind for thousands of clippings is done on a coarse 0.8-unit grid of `windAt(...).gust`, refreshed each frame and sampled bilinearly.

**Look:** dryness is `smoothstep(0, 0.85·life, age)`, from green to hay. While aloft, `edgeOn = 0.8·|sin(9·age + 20·seed)|` and the clipping is drawn nearer the camera. On the ground it flutters with `0.08·sin(6t + 40·seed)·smoothstep(0.35, 0.9, gust)`. Opacity also fades towards the frame edge, `smoothstep(0.15, 0.45, mask)`.

## 12. The scythe

### Blade shape (`SCYTHE_SHAPE`, `bladeShape` on the CPU)

The blade is a band along a circular arc: centre `C = (0, 1.35)`, radius `R = 1.5`, running from heel angle −0.42 to tip angle 0.32.

```
v     = p − C,  φ = atan(v.x, −v.y)
u     = (φ − heel)/(tip − heel)                     0 at the heel, 1 at the tip
depth = R − |v|                                     in from the back of the blade
w(u)  = 0.125·(1 − u)^0.6
shape = max(max(−depth, depth − w(u)), max(−u, u − 1)·R·(tip − heel))     a signed distance: < 0 inside
```

`local = rotate(p − pose, −angle) + (−0.13, −0.09)` places the cutting point at the pointer. On a touch screen the blade is drawn 0.6 units above the finger, so it isn't hidden.

### Swing controller

```
rest       = π/2 − 0.3, or that − π on the other side
sweep      = dot(vel, (−sin rest, cos rest))
if mowing and sweep < −1.2: switch sides                 swinging back the other way
in a stroke (sweep > 0.8):
  stroke  += sweep·dt
  swing    = side·(min(1.2, 1.1·stroke) − 0.6 + min(0.3, 0.03·sweep))
  a stroke ends after 0.12 s without forward sweep
ω         += (140·Δθ − 13·ω)·dt;   θ += ω·dt             spring, ζ = 13/(2√140) ≈ 0.55
edgeSpeed  = dot(vel, (−sin θ, cos θ))
cutting    = mowing and edgeSpeed > 0.8 and |Δθ| < 0.9
lift       → 1 when moving faster than 0.6 without cutting (rate 10)
opacity    → 1 while the tool is out (0.35 in a vortex), rate 12
```

`mowing` means the tool is out, the pointer is over the meadow, and there's no vortex.

```mermaid
stateDiagram-v2
  state "Resting" as Rest
  state "In a stroke" as Stroke
  state "Lifted" as Lift
  [*] --> Rest: tool taken up
  Rest --> Stroke: forward sweep over 0.8
  Stroke --> Stroke: cutting while edge speed over 0.8
  Stroke --> Rest: 0.12 s without forward sweep
  Rest --> Rest: sweep under -1.2 switches sides
  Rest --> Lift: moving fast without cutting
  Lift --> Rest: slows down
  Rest --> [*]: tool put down or Esc
```

### Cutting (`sweepCut`)

The CPU tests the same shape at 8 poses interpolated between last frame and this one:

- **Cells:** 0.12-unit cells, each harvested at most once every 39 s, with a hit margin of 0.05. Each hit cell can spawn clippings (§11), thrown forward along the stroke.
- **Flowers:** roots within the blade (margin 0.02) lose their whole head, at most once every 39 s.
- **Sound:** a "shick" plays once per stroke, after at least 3 cells are cut with `sweep > 2.5` and `stroke > 0.3`.

### Shading (`SCYTHE_FRAG`)

The sun is rotated into the blade's frame: `sun = normalize(light₂·0.55·shadowLen, 1)`, so the steel is lit from the same side the plants' shadows fall away from. Rounded parts use the normal `ROUND(n, x) = (n·x, √(1 − x²))` and diffuse light `0.42 + 0.68·max(0, N·sun)`.

- **Wooden handle:** fibre grain from `vnoise` along the pole, two knots, specular `pow(·, 14)`.
- **Grips:** `pow(·, 20)`.
- **Steel:** a ridge then a bevel, `slope = depth < 0.2 ? −0.8(1 − depth/0.2) : 0.35(depth − 0.2)`, specular `pow(·, 30)`, and a bright honed edge where `depth > 0.75`.
- **Collar:** an iron ring where blade meets handle.
- **Edges:** soft, about one pixel (`px = 0.006`).

## 13. Critters and fireflies

| Kind | Count (desktop / coarse) | Size |
| --- | --- | --- |
| butterfly | 4 / 2 | 0.13–0.17 |
| dragonfly | 2 / 1 | 0.20–0.24 |
| bee | 6 / 3 | 0.095–0.115 |
| firefly | 16 / 8 | 0.09–0.14 |
| moth | 3 / 2 | 0.15–0.20 |

Kinds are numbered 0 butterfly, 1 dragonfly, 2 firefly, 3 bee, 4 moth, and 40 is room for all of them at once. `stats().crittersAbroad` counts how many of each kind are actually out, in that order — a critter scaled to nothing still sits in the buffer, and that is the difference worth being able to see.

### Butterflies, dragonflies and bees

They move through three states, `fly`, `rest` and `hover`, plus `away` at night.

```mermaid
stateDiagram-v2
  state "Flying to a target" as Fly
  state "Resting on a flower" as Rest
  state "Hovering" as Hover
  state "Away for the night" as Away
  [*] --> Fly
  Fly --> Rest: arrives, butterfly or bee
  Fly --> Hover: arrives, dragonfly
  Rest --> Fly: timer runs out, new target
  Hover --> Fly: timer runs out
  Rest --> Fly: startled within 0.9
  Fly --> Fly: no arrival in 14 s, new target
  Fly --> Away: night over 0.3
  Rest --> Away: night over 0.3
  Away --> Fly: daylight returns
```

- **Targets:** a random flower that isn't clover and isn't more than 60 % bald. Failing that, a random spot. At night (`night > 0.3`) they fly off the page, to radius `view/2 + 1.5`, and come back by day.
- **Speed:**
  - butterfly: `(away ? 2.6 : 0.9) + 0.5·sin(2.3t)`, weaving `0.9·sin(3.1t)`
  - bee: `min(away ? 3 : 2.1, 0.5 + 2.5d)`, weaving `0.7·sin(9t)·min(1, d)`
  - dragonfly: `min(5.5, 1 + 3.5d)`
- **Steering:** `v += (desired − v)·(1 − e^(−k·dt))`, with k = 3 for butterflies, 6 for bees and 9 for dragonflies. The weave is added along the perpendicular.
- **Arrival** within 0.1 units: rest (or hover, for dragonflies) for 3–9 s, 0.9–2.9 s or 0.5–2.1 s. A target that isn't reached within 14 s is replaced.
- **Startle:** a resting critter within 0.9 units of the pointer flies 3 units away. Inside a vortex they're swirled like petals.
- **Drift:** wind carries them by `gust × 0.32 / 0.22 / 0.1`. A resting critter sways with its flower.
- **Heading** eases towards the velocity angle (minus π/2) at rate 10. **Height** eases to 0.15 when resting, which moves its shadow (`−light·(0.05 + 0.34·height)·shadowLen`).
- **Wings:** a butterfly flaps `|sin 13t|` in flight and opens and closes slowly at rest, closing in gusts. The others blur, `0.5 + 0.5·sin 60t`.

### Fireflies

```
home  = (sin(0.11t + s)·0.42W + sin(0.37t + 1.7s)·0.6,   cos(0.09t + 1.3s)·0.4H + cos(0.41t + s)·0.5)     Lissajous loops
v    += ((home − x)·0.9 − 1.5·v)·dt + windDir·gust·1.5·dt
blink = max(0, sin((0.9 + seed)·t + s))²
glow  = smoothstep(0.5, 1, night) · (0.3 + 0.7·blink) · mask(x)
```

The first 16 positions and glows go into `uFly`. The wind pass turns them into light on the ground, `Σ glowᵢ·exp(−2.6·d²)`, and plants add `c·(1.5, 1.6, 0.6)·light` (see `lit` in §15). A firefly sprite is `(0.85·e^(−7r²) + e^(−60r²))·glow`.

### Moths

A moth flies and weaves like a butterfly — the same states, the same wandering targets, the same `0.32` wind drift, the same slow wing beat — and is the one critter that keeps the opposite hours. Everything else fades out as it gets dark by `1 − smoothstep(0.5, 0.85, night)`; a moth fades **in** by `smoothstep(0.3, 0.75, night)`, so by day it costs nothing beyond its slot in the buffer.

It's drawn (`CRITTER_FRAG`, `vKind.x > 3.5`) as two overlapping ellipses per side held flat rather than raised: a forewing at `(0.46, 0.2)` with radii `(0.5, 0.4)` and a hind wing at `(0.34, −0.3)` with radii `(0.38, 0.3)`, over a narrow body. Three pale grey-brown bodies are picked by seed, darkened towards the wing edge, with a lighter dusty band across the forewing. Its shadow is the softest of any critter's, at alpha 0.22.

## 14. Weather

The weather loops through `waves → lull → waves → lull → blow → lull`. Waves last 6–10 s and the others 4–5 s. Every step that isn't a lull picks a new random direction. During a lull the direction wanders by `0.06·sin(0.13t)` per second.

```mermaid
stateDiagram-v2
  direction LR
  state "waves 6-10 s" as W1
  state "lull 4-5 s" as L1
  state "waves 6-10 s" as W2
  state "lull 4-5 s" as L2
  state "blow 4-5 s" as B
  state "lull 4-5 s" as L3
  [*] --> W1
  W1 --> L1
  L1 --> W2
  W2 --> L2
  L2 --> B
  B --> L3
  L3 --> W1
```

A held vortex pauses the cycle and stills the air.

| State | Strength target | Bands |
| --- | --- | --- |
| waves | 1 | 1 |
| blow | `0.82 + 0.18·sin(1.1t)·sin(0.4t)` | 0.12 |
| lull | 0.38 | 1 |

```
nightCalm = smoothstep(0.3, 1, night)                  at night a blow becomes a lull
target   *= 1 − 0.84·nightCalm
stilled   = a vortex in the last second  → target 0.18, and the cycle pauses
strength += (target − strength)·(1 − e^(−dt·(stilled ? 2.5 : 0.9)))
bands    += (bandsTarget − bands)·(1 − e^(−0.7dt))
angle    += wrap(targetAngle − angle)·(1 − e^(−0.6dt))
```

**What the ears get:** gust is sampled on a 4×3 grid over the view. `level = mean gust × heard share`, and `pan = clamp(2·(Σ gust·x / Σ gust)/(W/2), −1, 1)`. A steady blow is only heard fully once the direction has settled: `settled = smoothstep(0.6, 0.15, |angle error|)`.

## 15. Day cycle and colour grading

The day lasts 240 s: `dayPosition += dt/240`, unless a phase is locked.

| Phase | Starts at | Tint | Sun angle | Shadow length | Shadow | Night | Clouds |
| --- | --- | --- | --- | --- | --- | --- | --- |
| dawn | 0 | (0.93, 0.77, 0.73) | 0.2 | 2.2 | 0.7 | 0.12 | 0.7 |
| midday | 0.22 | (1, 1, 1) | 2.1 | 1.0 | 1.0 | 0 | 1.0 |
| golden hour | 0.5 | (1.1, 0.9, 0.66) | 2.95 | 2.4 | 0.9 | 0 | 0.8 |
| dusk | 0.64 | (0.68, 0.58, 0.74) | 3.2 | 2.6 | 0.4 | 0.5 | 0.4 |
| night | 0.82 | (0.5, 0.6, 0.82) | 1.6 | 1.4 | 0.4 | 1.0 | 0.2 |

```mermaid
gantt
  title Day cycle, 240 s
  dateFormat X
  axisFormat %s s
  section Phase
  dawn         : 0, 53
  midday       : 53, 120
  golden hour  : 120, 154
  dusk         : 154, 197
  night        : 197, 240
```

```
blend     = smoothstep(0, 1, (position − startᵢ) / (startᵢ₊₁ − startᵢ))     across the whole segment
value    += (mix(phaseᵢ, phaseᵢ₊₁, blend) − value)·(1 − e^(−2.2dt))       eased, so a jump fades over a second or two
uTint     = phase tint · season tint                                     the hour and the year, both at once (§22)
uLight    = (cos angle, sin angle)                                       shadows fall along −uLight
reported  = blend < 0.5 ? i : i + 1                                      the dot shown as current
```

**Grading** is applied by every coloured shader:

```
grade(c) = mix(c, luminance(c), 0.25·night) · tint                      luminance = dot(c, (0.3, 0.59, 0.11))
lit(c, glow) = grade(c) + c·(1.5, 1.6, 0.6)·glow                         firefly light
```

## 16. Render passes

```mermaid
flowchart TD
  V{"vortex at least 0.03<br/>and motion allowed?"}
  V -- no --> MS["main scene to canvas"]
  V -- yes --> RT["main scene to 2x MSAA target"]
  RT --> SW["SWIRL_FRAG to canvas"]
  MS --> OV["overlay without clearing<br/>clippings, petals, critters, scythe"]
  SW --> OV
```

**Main scene**, drawn into the canvas, which is transparent around the frame:

| Order | Object | Blending | Depth |
| --- | --- | --- | --- |
| −1 | ground | none (premultiplied alpha by hand) | write |
| 0 | grass | opaque | test + write |
| 0 | stems | opaque | test + write |
| 0 | flower heads | alpha to coverage, One/Zero | test + write |
| 2 | flower shadows | transparent | test only |

**Swirl post pass** (`SWIRL_FRAG`), used only while `vortex ≥ 0.03`. The scene is rendered into a 2× MSAA target, then resampled:

```
r   = |d| / reach,  w = amount·exp(−1.3r²)·smoothstep(0, 0.12, r)
arc = 0.06·w / (0.4 + r)                                        further round, in angle, near the middle
9 taps: rotate d by tᵢ ∈ [−arc/2, arc/2] and scale by (1 − 1.1tᵢ)   rotating and drawing in → a spiral smear
```

**Overlay**, drawn on top without clearing, so it still depth-tests against the grass:

| Order | Object | Depth |
| --- | --- | --- |
| −1 | clippings | test |
| 0 | petals | test |
| 1 | critter shadows | none |
| 2 | critters | none |
| 5 | scythe shadow | none |
| 6 | scythe | none |

The overlay is drawn after the swirl, so particles and critters aren't smeared.

## 17. Performance

- **Budgets:** device pixel ratio ≤ 1.5. Blade caps of 55 000, or 18 000 on coarse pointers or screens narrower than 760 px. Coarse devices also get fewer petals, clippings, critters and flowers.
- **Adaptive quality:** `frameMs += (elapsed − frameMs)·0.05`. After 45 frames, every frame over 25 ms adds to a slow counter, and good frames subtract. At 50 the engine steps down: first pixel ratio −0.5 (to a minimum of 1), then grass instance count ×0.72. It takes at most 4 steps.
```mermaid
flowchart LR
  F["frame time EMA"] --> S{"over 25 ms<br/>after 45 frames?"}
  S -- yes --> C["slow counter + 1"]
  S -- no --> D["slow counter - 1"]
  C --> T{"counter over 50<br/>and under 4 steps?"}
  T -- no --> F
  T -- yes --> P{"pixel ratio over 1?"}
  P -- yes --> R["pixel ratio - 0.5"]
  P -- no --> G["grass count x 0.72"]
  R --> F
  G --> F
  D --> F
```

- **Idle:** after 30 s without input and with no vortex, every other frame is skipped.
- **Paused:** the loop stops when the meadow scrolls out of view (IntersectionObserver), when the tab is hidden, and on WebGL context loss.
- **Reduced motion:** a single still frame at midday, with critters and the scythe hidden.
- **Cheap paths:** the cut field only steps while something is regrowing, clippings read wind from the gust grid, and the firefly light is computed once per frame in the wind pass, not per vertex.

## 18. Audio

Everything is synthesized with Web Audio (`audio.js`). The noise sources are looped buffers whose ends cross-fade over 50 ms:

- **white:** `Math.random()`
- **brown:** a leaky running sum, `y = (y + 0.02w)/1.02`, ×3.5
- **pink:** Paul Kellet's filter, seven one-pole sections summed and scaled by 0.11

```mermaid
flowchart LR
  BR["brown noise"] --> AIR["air bed"]
  BR --> GU["gust rumble"]
  PK["pink noise"] --> GH["gust hiss"]
  GU --> GP["gust panner"]
  GH --> GP
  BR --> RO["roar"]
  BR --> BO["body"]
  PK --> HI["hiss"]
  PK --> RU["rustle"]
  BR --> VX["vortex band"] --> LFO["1.5 Hz beat"]
  OSC["4.35 and 4.72 kHz tones"] --> CR["crickets, gated"]
  ONE["one-shots: swoosh, shick"] --> CP["blade panner"]
  AIR --> MA["master 0.55"]
  GP --> MA
  RO --> MA
  BO --> MA
  HI --> MA
  RU --> MA
  LFO --> MA
  CR --> MA
  CP --> MA
  PU["pulse, puff, draw"] --> MA
  MA --> OUT["speakers"]
```

| Layer | Chain | Driven by |
| --- | --- | --- |
| air bed | brown → low-pass 220 Hz | `0.025 + 0.12·air`, halved at night |
| gusts | brown → low-pass `200 + 700·gust` Hz; pink → band-pass 1.5 kHz → low-pass 3 kHz; panned | `0.7·gust^1.4`, `0.16·gust²`; pan from §14 |
| blow | brown → low-pass 110 Hz (roar); brown → low-pass `320 + 650·blow` Hz (body); pink → band-pass `800 + 500·blow` Hz (hiss) | `0.5·blow`, `0.75·blow^1.2`, `0.14·blow²` |
| rustle | pink → band-pass `900 + 500·k` Hz → low-pass 2.4 kHz, with `k = 1 − e^(−brush/4.5)` | `0.2·k` |
| vortex | brown → band-pass `170 + 300·vortex` Hz, amplitude-modulated by a 1.5 Hz LFO (depth 0.14) | `0.38·vortex²` |
| crickets | 4350 Hz and 4720 Hz tones gated by looped chirp patterns (4 chirps per 0.71 s and 3 per 0.93 s), panned left and right | `0.03·max(0, night − 0.35)/0.65` |

One-shots:
- **pulse** (click): a brown-noise band sweep 260 → 700 → 240 Hz over 1.3 s
- **puff** (vortex released): 240 → 620 → 200 Hz over 1.8 s
- **swoosh** (stroke): pink, high-pass 1.1 kHz, band sweep `2 → 3.4–4.6 → 1.8` kHz over 0.30–0.42 s
- **shick** (cutting): a 70 ms white-noise click, band-pass 3.6 → 5.6 kHz, plus rings at 6230 Hz and 8340 Hz
- **draw** (scythe taken up): an optional recorded sample, `public/meadow/scythe-draw.mp3`

All changes glide with `setTargetAtTime`. The master gain is 0.55, and the audio context is suspended 0.7 s after muting.

## 19. Cloud shadows

`clouds.js` draws three clouds as DOM canvases at half resolution, moved with CSS transforms:

- **Shape:** 14–19 circles inside a rotated ellipse (radii 95–120 × 70–90 in a 300-unit box), each with radius `(24–50)·(1.15 − 0.45r)`. They're filled with `rgba(4, 16, 12, 0.34)` and blurred by 1.2 % of the cloud's size.
- **Holes:** six blurred `destination-out` circles thin each cloud so it doesn't read as one flat blot.
- **Motion:** speeds of 15, 19 and 13 px/s, with a slight vertical drift (±12.5 %). A cloud that leaves on the right comes back on the left at a random height.
- **Daylight:** the layer's opacity is the phase's cloud value, through the `--cloud` CSS property.

## 20. Page shell and controls

**Markup** (`App.jsx`): a fixed `<main class="meadow framed">` holds the masked fallback, the canvas (overhanging by `--pad`), the cloud layer, the controls and the Blade tuning panel. The classes `live`, `static` and `mowing` switch the CSS states. While mowing, the cursor is hidden in favour of the drawn scythe.

```mermaid
stateDiagram-v2
  [*] --> loading
  loading --> live: createMeadow returns an engine
  loading --> static: no WebGL
  live --> live: mask, phase, tool, sound and blade changes
```

**Phase dots** (`Controls.jsx`):
- A tap calls `setPhase(i, double)`, where `double` is a second tap on the same dot within 400 ms. That locks the phase, and the locked dot shows as a ring.
- Hints read "`name` · tap twice to lock" or "`name` · locked". A hint appears on mouse hover or keyboard focus, for 1.6 s after a double tap, and for 2.6 s on the very first tap (remembered in `localStorage` under `meadow-lock-hint`).
- The engine's `onPhase(index, locked)` updates the pressed dot as the day turns.

**Sound:** browsers only allow audio after a user gesture. So the first `pointerdown` or `keydown` anywhere (capture phase) calls `setSound(true)`, and the toggle mutes and unmutes from then on. If Web Audio is missing, the button is hidden.

**Tools:** the control bar holds the camera button first, then a divider, then one button per tool — hand, scythe, gust and water (§23). Each calls `setTool`, shows its own hint for 1.8 s, and Esc puts whatever is held away.

**Blade tuning** (`BladeTuning.jsx`): a top-right toggle opens the four seasons, the four blade presets, five range inputs, "Reset defaults", the seed box with Shuffle, "Copy link to this meadow" and "Save as poster". `App` keeps the values in state and passes them to `setBlades` on every change, saves them to `localStorage` under `meadow-blades`, and re-applies them when the engine is recreated.

**Styles** (`meadow.css`): the controls are absolutely placed pills, with larger touch targets on coarse pointers. With reduced motion the phase dots and scythe are hidden, because the engine shows a still frame.

**Debug overlay** (`DebugOverlay.jsx`): `?debug` puts the engine on `window.__meadow` and shows a readout in the corner, polled from `stats()` four times a second — frame time and fps, draw calls and triangles, blades placed and drawn, flowers, petals, critters out by kind, quality steps, wind, phase, season, tool, the camera's energy and gust, the keyboard cursor, and the live finger read with its `reach` ratios (§24).

## 21. Seeds and shareable links

Every plant's position, height, tone and tilt comes out of one 32-bit number, so a meadow is completely described by its seed plus the handful of settings on the panel. `urlState.js` puts that description in the query string; nothing in it touches the engine, so a hand-edited link can only ever be clamped, never break the page.

| Key | Means | Left out when |
| --- | --- | --- |
| `seed` | The seed, as a number | It's `20261116` |
| `season` | `spring`, `summer`, `autumn`, `winter` | It's summer |
| `phase` | `dawn`, `midday`, `golden-hour`, `dusk`, `night` | No phase is locked |
| `w`, `f`, `t`, `c`, `b` | width, fullness, tip taper, curl, brightness, to 3 decimals | Within 1e-9 of the default |

- `normaliseSeed(value)` takes a number as it is, and hashes a word with FNV-1a (`h = 2166136261`, then `h = imul(h ^ charCode, 16777619)`) so `?seed=spring` is a seed as much as `?seed=42` is. Anything unusable falls back to the default.
- A value outside a slider's range is clamped to it by `clampBlade`, and an unknown season or phase name is ignored rather than refused.
- Defaults are omitted from the query, so a link to the meadow as it ships is just the bare URL.
- `syncUrl` keeps the address bar in step with `history.replaceState`, which adds no history entries, so Back still leaves the page. Copying the URL out of the address bar works exactly as the button does.
- `readUrlState` also reports `hasSeed` and `hasBlades`, so a caller can tell "the default" apart from "spelled out as the default".
- `?camera=off` keeps the camera off for a link (§24), and `?debug` turns on the readout. Neither is part of the shareable state.

## 22. Seasons

A second axis beside the time of day. Summer is exactly the meadow that ships — tint of one, flowers unscaled, nothing dried — so the default is unchanged and every other season is a departure from it.

| Season | Tint | Flowers | Dry |
| --- | --- | --- | --- |
| spring | (0.96, 1.03, 0.95) | ×1.45 | 0 |
| summer | (1, 1, 1) | ×1 | 0 |
| autumn | (1.09, 0.94, 0.76) | ×0.5 | 0.55 |
| winter | (0.87, 0.92, 1.02) | ×0.1 | 0.82 |

Three knobs, all of which the field already had:

- **Tint** multiplies the hour's tint into `uTint` (§15), so a golden hour in autumn is both at once rather than one replacing the other.
- **Flowers** scales `FLOWER_DENSITY` per type (§4). That's decided when flowers are placed, so `setSeason` re-lays the meadow — off the same seed, so the grass comes back identically and only the flowers change.
- **Dry** goes into `uDry` and mixes the blades towards straw from the tips down (§6), weighted by each tuft's own tone so the field dries unevenly rather than as one flat wash.

Nothing else in the engine knows about the year: the weather, the critters and the day cycle run exactly as before.

## 23. Tools: gust and water

`TOOLS` is `['hand', 'scythe', 'gust', 'water']`. Both new tools reuse a field that was already there rather than adding one.

**Gust** is the push field with a wider radius and more weight behind it, so the pointer blows the grass flat instead of parting it:

```
uRadius   eases towards 2.4 instead of 0.95, at rate 6
uStrength = brush · 2.6     (the hand is 1; with the scythe out, 0.5)
held down: a ring burst of (2.6, 0.85, radius 5) every 0.45 s, with a puff
```

**Water** is a soak stamped into the cut field (§5), radius 0.85, which runs the 8-second regrow wait down 14× faster and then pulls the cut amount down at 0.85 per second — so mown ground comes back in seconds instead of the best part of a minute:

```
waterAmount += ((watering ? (down ? 1 : 0.45) : 0) − waterAmount)·(1 − e^(−7dt))
uWater = (pointer.x, pointer.y, 0.85, waterAmount)        w = 0 switches the whole branch off
```

Putting a tool away doesn't snap either of them off: the radius and the soak ease back on their own in `updateInteraction`, because a watered patch drying out over a moment looks right and a cut does not.

## 24. Other ways in: keyboard, camera, hands

The meadow's whole interaction used to be a pointer sweeping over the canvas. Three more ways in feed the same virtual pointer, so brushing, picking, the vortex and every tool work identically through all of them.

**Precedence.** A real pointer always wins. The keyboard takes over 400 ms after the last pointer event, and the camera 1200 ms after it — long enough that a mouse put down for a moment doesn't hand control away mid-stroke.

```mermaid
flowchart TD
  P["pointer event in the last 400 ms?"] -- yes --> Ptr["the mouse or finger drives"]
  P -- no --> K{"keyboard cursor active?"}
  K -- yes --> Key["arrow keys drive"]
  K -- no --> M{"over 1200 ms since a pointer,<br/>and the camera is on?"}
  M -- yes --> Cam["movement or a hand drives"]
  M -- no --> Idle["nothing drives"]
```

### Keyboard (`keyboardPointer.js`)

`createKeyboardCursor()` is the state machine on its own, with no DOM in it. Arrow keys or WASD move at 0.42 of the view per second, ×2.3 with shift, clamped to ±0.5 of the view. Diagonals are normalised by `1/|d|`, so they travel at the same speed as the straight directions rather than faster. Space or Enter presses — held, that's a vortex, exactly as holding the mouse down is. Escape resets to the middle and reports `null`, which releases the meadow.

The wrapper never steals a key from somebody typing in the seed box (it ignores events from inputs, textareas, selects and contenteditable) or from a browser shortcut (meta, ctrl or alt held). Its rAF loop stops itself as soon as nothing is held and nothing is pressed. A step with a non-finite `dt` — a tab waking up, a first frame with no previous timestamp — is treated as zero rather than teleporting the cursor.

### Camera motion (`camera.js`)

Each frame is drawn mirrored into a 48 × 36 canvas, converted to luma (`0.299r + 0.587g + 0.114b`), compared with the frame before it and thrown away. No model, no network, nothing stored.

```
diff  = |luma − previous| per cell,  counted only where diff ≥ 0.055
still unless at least 5 cells moved
cx    = Σ diff·x / Σ diff / (47) − 0.5,   cy = 0.5 − Σ diff·y / Σ diff / (35)
energy = min(1, Σ diff / (48·36) · 11)              normalised, so distance from the camera doesn't matter
smooth += (c − smooth)·(1 − e^(−9dt))               a flicker in one corner can't teleport the gust
dx, dy = (smooth − last) / dt
```

Sampled at 30 Hz. The engine turns that into a gust on top of whatever the weather is doing (§14), building fast and falling away slowly, and leans the wind the way the hand went:

```
want        = present ? min(1, energy·1.4) : 0
motionGust += (want − motionGust)·(1 − e^(−dt·(rising ? 4.5 : 0.7)))
if travelling over 0.35: windHeading turns towards atan2(dy, dx) at rate 2.2·motionGust
strength    = min(1.7, strength + motionGust·1.05)
```

When no pointer has been used for 1200 ms, the centre of the movement also becomes the pointer, so waving brushes the grass where your hand is.

### Hand gestures (`gestures.js`)

The one part of the project that needs more than arithmetic: counting fingers from a picture isn't something a frame difference can do. MediaPipe's hand landmarker returns 21 points per hand; everything after that is plain maths here, and is tested as such. The runtime and model are fetched from a CDN the first time gestures are switched on — about 10 MB, cached afterwards — imported lazily so none of it is in the bundle a normal visit downloads. Nothing is uploaded. If the fetch fails the camera stays on with motion-only wind and says so.

**Counting.** Measured on MediaPipe's **world** landmarks, which are in metres about the hand's own centre. Image landmarks are normalised separately across the width and the height, which stretches a hand held upright and moves every ratio with it.

```
finger up:  |wrist → tip| / |wrist → pip| ≥ 1.18          a straight finger reaches about half as far again
thumb out:  |tip → pinky knuckle| / |ip joint → pinky knuckle| ≥ 1.05
```

The thumb needs its own test because it doesn't curl into the palm, it folds across it: reach from the wrist says nothing about it, since a tucked thumb is still further out than its own knuckle. What does change is which side of its own joint the tip sits on relative to the little finger. Judging it like a finger counts a tucked thumb as up, which reads every fist as "one".

**Settling.** `createGestureSmoother(4)` holds a gesture back until it has been read 4 times running, so a hand passing through the frame changes nothing. The reader runs at 20 Hz, with `numHands: 1`, the GPU delegate where it exists and the CPU where it doesn't.

**What each gesture does.** Every one does something none of the others do:

| Gesture | Fingers up | Effect |
| --- | --- | --- |
| fist | 0 | Stops the clock (`setFrozen(true)`): day, weather, grass, critters and petals in mid-air all hold, and the meadow carries on being drawn |
| one | 1 | The hand |
| two | 2 | The scythe |
| three | 3 | The gust |
| four | 4 | The watering can |
| open palm | 5 | On to the next time of day |

`gestureAction(gesture, current)` returns `{ tool, frozen, trigger }`. The first two are state and hold for as long as the gesture does; `trigger` is a one-shot the caller fires only when the gesture has just changed, or a raised palm would race through the whole day in a second. An unrecognised gesture, or no hand at all, changes nothing. The hand's palm position keeps steering the meadow while it gestures, as movement does on its own.

**Starting.** The camera starts itself on load, in gesture mode. Browsers that won't hand over a camera without a user gesture report `needs-gesture`, and the next click or key anywhere on the page retries. Switching it off is remembered in `localStorage` under `meadow-camera`, so nobody is asked twice, and `?camera=off` keeps it off for a link. The preview sits above the control bar with the live finger read beside it, so a misread is visible rather than mysterious.

## 25. Posters

`poster(scale)` returns the meadow as it stands as a PNG data URL, rendered at `scale` × the screen's own pixel ratio and capped at what the GPU will give:

```
want  = clamp(scale, 1, 4) · min(devicePixelRatio, 2)
limit = maxTextureSize / max(w, h) in CSS pixels
ratio = clamp(want, 1, limit)
```

The canvas is created without `preserveDrawingBuffer`, because keeping every frame around costs memory for nothing. So the pixel ratio is raised, the frame is drawn and read in the same turn — before the browser composites and clears it — and the ratio is put back in a `finally`, with a re-render, so a failed read can't leave the page at poster size. The background is transparent outside the painted frame, so the PNG drops onto anything. The filename carries the seed and the time of day (`meadow-1676751724-midday.png`), and the link in the address bar brings that meadow back.

## 26. Tests and CI

```
npm test            unit tests (vitest)
npm run test:browser  build, serve dist, drive headless Chromium
```

**Unit tests** (`test/`, 301 across 6 files) cover the parts that are plain maths:

| File | Covers |
| --- | --- |
| `noise.test.js` | Seeded PRNG determinism and distribution, pinned values for the shipped seed, value noise bounds and continuity, fbm range, smoothstep edges, and `simplex()` against `glslOracle.js` |
| `glslOracle.js` | Not a test: a literal line-by-line transliteration of the GLSL `snoise()`, as an independent oracle for the hand-optimised CPU `simplex()`. They have to agree to within 1e-9 |
| `shaders.test.js` | Every GLSL string: balanced delimiters, no duplicate uniform, varying or function declarations, every declared uniform used, varyings matching across each vert/frag pair |
| `urlState.test.js` | Round-tripping, clamping, defaults omitted, malformed links |
| `camera.test.js` | The motion tracker against synthetic frames |
| `keyboardPointer.test.js` | The cursor state machine |
| `gestures.test.js` | `classifyHand` on synthetic hands, the smoother, and that no two gestures share an effect |

One hole came out of this: `smoothstep` returned NaN when its two edges were equal. Two call sites compute an edge from a lifetime and so could collapse to zero width — `smoothstep(flight·0.75, flight, age)` for petals and `smoothstep(0, life·0.85, age)` for clippings — but both loops `continue` on `life <= 0` before reaching them, so neither was reachable in the running meadow. The guard returns the step's limit rather than NaN, which makes the function safe to call with computed edges; it did not fix a live defect.

**Browser smoke test** (`test/smoke.mjs`, 59 checks) builds the site, serves `dist` on an ephemeral port and drives headless Chromium — `--use-angle=metal` on macOS, SwiftShader on CI — with a fake camera device. It asserts no page errors, no shader compile or link failures and no unexpected 404s, then drives the real UI: sliders and presets, seeds and share links, the camera and its fallback when the CDN is unreachable, the keyboard cursor, each tool, the poster, the seasons, and the critters out by day and by night. Things that can't be eyeballed from a screenshot are checked through `stats()` instead.

**CI** (`.github/workflows/ci.yml`): on every pull request and every push to `main` — node 20, `npm ci`, `npm test`, `npm run build`, then Chromium and the smoke test, uploading `01-meadow/dist` as an artifact. A new push cancels the run still going for the old commit.
