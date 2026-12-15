# Meadow algorithms: brief

A one-page tour of how the meadow works. Every formula and constant is in [algorithms-detailed.md](algorithms-detailed.md).

## Shape of the code

```mermaid
flowchart LR
  React["React shell<br/>App, Controls, BladeTuning,<br/>CameraHud, DebugOverlay"] -- "createMeadow / set*" --> Engine["createMeadow.js<br/>plain three.js"]
  Engine -- "onPhase / stats" --> React
  Mask["frameMask.js"] -- "setMask" --> Engine
  Input["keyboardPointer.js<br/>camera.js<br/>gestures.js"] -- "setKeyPointer / setMotion<br/>setTool / setFrozen" --> React
  Url["urlState.js"] <--> React
  Settings["settings.js<br/>plain numbers"] --> React
  Settings --> Engine
  Engine --> Shaders["shaders.js"]
  Engine --> Audio["audio.js"]
  Engine --> Noise["noise.js"]
  React --> Clouds["clouds.js"]
```

The scene is a top-down orthographic camera at a fixed **100 px per world unit**, so plants are the same size on every screen. Height is `+z`, and opaque plants are depth-tested.

`settings.js` holds the plain numbers — phases, blade range and presets, seasons, tools, gestures, the seed — with no three.js in it, so the UI, the shareable link and the tests all read the numbers the engine runs on.

## Each frame

```mermaid
flowchart LR
  A["day cycle"] --> B["pointer, vortex,<br/>scythe, weather"]
  B --> C["GPU fields:<br/>wind, spring, slow, cut"]
  C --> D["petals, clippings,<br/>critters"]
  D --> E["draw scene,<br/>swirl, overlay"]
```

## The algorithms

| Area | In one line |
| --- | --- |
| **Randomness** | Mulberry32 seeded generator (seed `20261116` unless a link asks for another), so the same meadow every time; integer-hash value noise and 2-octave fbm on the CPU |
| **Simplex noise** | 2D simplex (skew `F₂ = (√3−1)/2`, mod-289 permutation, radial falloff `(0.5 − d²)⁴`, ×130), the same on CPU and GPU |
| **Frame** | An SVG filter chain (warp, blur, mottle, grain, threshold) paints a watercolour edge; its alpha decides where plants grow |
| **Layout** | Rejection sampling: tufts of 4–16 blades where the mask and a density noise allow; flowers in per-type drifts; a fringe leaning out over the frame edge |
| **Wind** | Simplex bands along the wind plus a faster layer and sideways turbulence; `bands` blends rolling waves into a steady blow |
| **Spring field** | A damped spring towards the pointer's target, coupled to neighbours so pushes ripple: `acc = 62(T−s) − 6.2v + 150(around−s)` |
| **Slow field** | Exponential approach, fast down (rate 11) and slow back up (0.85) |
| **Cut field** | The scythe's signed-distance shape stamped along its path; 8 s wait, then regrowth `cut −= dt(0.006 + 0.085·cut)` |
| **Grass blade** | Root fixed; tip = lean + wind + push, clamped to 97 % of length; quadratic bend `rest·t + (tip−rest)·t²`; height from `√(1 − tip²/L²)`; width tapers by `t^2.4`; opaque, with MSAA edges |
| **Flowers** | Heads offset by wind sampled upstream (lag), push and a bob; tilted heads foreshorten; petals drawn in polar coordinates; heads close at night |
| **Pointer** | A smoothed velocity brushes the fields; holding still for 0.4 s makes a vortex; a click or a released vortex sends out a ring burst |
| **Petals** | Knocked off by fast brushing, vortices, clicks and the scythe; about 9 per head; wind-blown particles that tumble; heads regrow after 5 s |
| **Clippings** | Thrown forward by the scythe; gravity, bounce, rolled along by a steady blow; read wind from a coarse gust grid; dry to hay |
| **Scythe** | A circular-arc blade; a spring-driven swing (`ω̇ = 140Δθ − 13ω`) per side; cuts only on a forward sweep along its edge |
| **Critters** | Steering agents (fly, rest, hover, away at night); fireflies loop on Lissajous paths and light the plants around them; moths keep the opposite hours and are only out after dusk |
| **Weather** | A loop of waves, lulls and one steady blow; calmer at night; stilled by a held vortex |
| **Day** | 240 s through dawn, midday, golden hour, dusk and night; eased blending; tint, sun angle and shadow length per phase; double tap locks |
| **Post** | While a vortex is held, a 9-tap spiral smear around it |
| **Performance** | Blade caps per device; drop pixel ratio, then grass density, when frames run slow; half rate when idle; pause offscreen; still frame for reduced motion |
| **Audio** | Brown, pink and white noise through filters for wind, rustle, vortex and crickets; one-shots for the scythe and bursts |
| **Blade tuning** | Five live uniforms (width, fullness, tip taper, curl, brightness); the defaults are the untuned blade |
| **Seasons** | A tint over the hour's own, a flower count, and a straw mix from the tips down; summer is the meadow unchanged |
| **Tools** | Gust is the push field at 2.5× radius and weight; water stamps a soak into the cut field that runs regrowth 14× faster |
| **Seed and link** | Any number or word hashes to a 32-bit seed; the seed, season, locked phase and blades ride in the query string, defaults left out |
| **Keyboard** | Arrow keys or WASD drive a cursor at 0.42 view/s, space presses it, Esc lets go — the same virtual pointer the camera uses |
| **Camera wind** | A 48 × 36 luma thumbnail differenced against the last frame; where it changed and by how much becomes a gust and leans the wind |
| **Hand gestures** | MediaPipe's 21 landmarks; `tip/pip` reach past 1.18 counts a finger, the thumb is judged against the pinky knuckle; 4 readings to settle |
| **Poster** | Pixel ratio raised, drawn and read in one turn (no `preserveDrawingBuffer`), capped by `maxTextureSize`, then put back |

## Interaction at a glance

```mermaid
stateDiagram-v2
  [*] --> Brushing: pointer, arrow keys, or a hand on camera
  Brushing --> Vortex: hold still 0.4 s
  Vortex --> Brushing: release, ring burst
  Brushing --> Brushing: click, ring burst and petals
  Brushing --> Mowing: scythe taken up
  Mowing --> Brushing: Esc or toggle
  Brushing --> Gusting: gust taken up
  Gusting --> Brushing: Esc
  Brushing --> Watering: watering can taken up
  Watering --> Brushing: Esc
  Brushing --> Frozen: a fist held up to the camera
  Frozen --> Brushing: hand opens
```

A real pointer always wins; the keyboard takes over 400 ms after the last pointer event, the camera 1200 ms after it.
