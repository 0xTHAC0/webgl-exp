# Meadow algorithms: brief

A one-page tour of how the meadow works. Every formula and constant is in [algorithms-detailed.md](algorithms-detailed.md).

## Shape of the code

```mermaid
flowchart LR
  React["React shell<br/>App, Controls, BladeTuning"] -- "createMeadow / set*" --> Engine["createMeadow.js<br/>plain three.js"]
  Engine -- "onPhase" --> React
  Mask["frameMask.js"] -- "setMask" --> Engine
  Engine --> Shaders["shaders.js"]
  Engine --> Audio["audio.js"]
  Engine --> Noise["noise.js"]
  React --> Clouds["clouds.js"]
```

The scene is a top-down orthographic camera at a fixed **100 px per world unit**, so plants are the same size on every screen. Height is `+z`, and opaque plants are depth-tested.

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
| **Randomness** | Mulberry32 seeded generator (seed `20261116`), so the same meadow every time; integer-hash value noise and 2-octave fbm on the CPU |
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
| **Critters** | Steering agents (fly, rest, hover, away at night); fireflies loop on Lissajous paths and light the plants around them |
| **Weather** | A loop of waves, lulls and one steady blow; calmer at night; stilled by a held vortex |
| **Day** | 240 s through dawn, midday, golden hour, dusk and night; eased blending; tint, sun angle and shadow length per phase; double tap locks |
| **Post** | While a vortex is held, a 9-tap spiral smear around it |
| **Performance** | Blade caps per device; drop pixel ratio, then grass density, when frames run slow; half rate when idle; pause offscreen; still frame for reduced motion |
| **Audio** | Brown, pink and white noise through filters for wind, rustle, vortex and crickets; one-shots for the scythe and bursts |
| **Blade tuning** | Five live uniforms (width, fullness, tip taper, curl, brightness); the defaults are the untuned blade |

## Interaction at a glance

```mermaid
stateDiagram-v2
  [*] --> Brushing: pointer over the meadow
  Brushing --> Vortex: hold still 0.4 s
  Vortex --> Brushing: release, ring burst
  Brushing --> Brushing: click, ring burst and petals
  Brushing --> Mowing: scythe taken up
  Mowing --> Brushing: Esc or toggle
```
