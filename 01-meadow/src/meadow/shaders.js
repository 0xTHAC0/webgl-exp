// GLSL for the meadow.
// Shared chunks (FIELD_COMMON, FLOWER_COMMON, GRADE, SCYTHE_SHAPE) are spliced into the programs that need them.

export const FIELD_COMMON = /* glsl */ `
uniform float uTime;
uniform vec4 uRect;        // the world rectangle the push field and the wind cover: min.xy, size.xy
uniform sampler2D uSpring; // xy: displacement that springs back quickly, with a little overshoot
uniform sampler2D uSlow;   // xy: displacement that takes its time to stand back up

uniform sampler2D uWind;   // the wind over the same rectangle, worked out once a frame: push.xy, gust strength, firefly light
uniform vec2 uWindLag;     // how far the wind travels in a second, to read it as it was a moment ago

// xy is the push on a plant (roughly 0..1 along the wind), z the gust strength alone. \`lag\` is in seconds.
vec3 windAt(vec2 p, float lag) {
  return texture2D(uWind, (p + uWindLag * lag - uRect.xy) / uRect.zw).xyz;
}

uniform float uNightV;     // 0 by day, 1 at night

// How much firefly light falls here: it rides in the wind texture's fourth channel, worked out once a frame for
// the whole field and not per vertex. Nothing to read by day.
float glowAt(vec2 p) {
  if (uNightV < 0.3) return 0.0;
  return texture2D(uWind, (p - uRect.xy) / uRect.zw).a;
}

// Where the scythe has been: r is how much of the grass here is cut away (0 standing, 0.85 fresh stubble), g the
// seconds left before it starts to grow back (see CUT_FRAG).
uniform sampler2D uCut;
float cutAt(vec2 p) {
  return texture2D(uCut, (p - uRect.xy) / uRect.zw).r;
}

vec4 pushAt(vec2 p) {
  vec2 uv = (p - uRect.xy) / uRect.zw;
  return vec4(texture2D(uSpring, uv).xy, texture2D(uSlow, uv).xy);
}

float cloudAt(vec2 p, float t) {
  return 1.0; // the clouds are drawn over the page, as on the pond
}
`
export const FLOWER_COMMON = /* glsl */ `
attribute vec2 aRoot;
attribute vec4 aHead; // height, radius, type, rotation
attribute vec4 aRnd;  // phase, flex, petal count, tint
attribute vec3 aLean; // resting head offset.xy, share of the petals knocked off (0..1)

// A flower in the scythe's path loses its head and most of its stem, and grows back with the grass round it. Clover
// lies under the blade.
float flowerCut() {
  return aHead.z > 3.5 ? 0.0 : cutAt(aRoot);
}
float flowerHeight() {
  return aHead.x * (1.0 - flowerCut() * 1.05);
}

vec2 headOffset(out float pushed, out float gust) {
  float h = flowerHeight();
  float phase = aRnd.x;
  float flex = aRnd.y;
  vec3 w = windAt(aRoot, 0.3 + phase * 0.25);
  vec4 pf = pushAt(aRoot);
  vec2 push = mix(pf.xy, pf.zw, 0.35 + 0.5 * phase) * (0.7 + 0.7 * flex);
  float bob = sin(uTime * (1.2 + phase * 1.1) + phase * 31.0);
  vec2 o = aLean.xy + w.xy * h * 0.4 * flex + vec2(-w.y, w.x) * bob * 0.07 * h + push;
  float m = length(o);
  float mx = h * 0.92;
  if (m > mx) o *= mx / m;
  pushed = length(push);
  gust = w.z;
  return o;
}
`
export const GRADE = /* glsl */ `
uniform vec3 uTint;
uniform float uNight;
vec3 grade(vec3 c) {
  float l = dot(c, vec3(0.3, 0.59, 0.11));
  return mix(c, vec3(l), uNight * 0.25) * uTint;
}
// the same, plus whatever the fireflies throw on it
vec3 lit(vec3 c, float glow) {
  return grade(c) + c * vec3(1.5, 1.6, 0.6) * glow;
}
`
export const GRASS_VERT = /* glsl */ `
${FIELD_COMMON}
attribute vec2 aRoot;
attribute vec4 aDir;  // direction.xy, length, lean
attribute vec4 aVar;  // half width, hue, flex, phase
attribute vec2 aVar2; // tuft tone, floppiness
uniform vec2 uLight;
// blade tuning (the defaults give the original blade): width scale, how long the blade stays full before it narrows,
// how far the tip closes to a point (1 = sharp, lower = blunter), and a sideways curl
uniform float uBladeWidth;
uniform float uBladeFullness;
uniform float uTipTaper;
uniform float uBladeCurl;
varying float vT;
varying float vSide;
varying vec3 vTone; // hue, tuft tone, dryness
varying float vSheen;
varying float vCloud;
varying float vGlow;
varying float vCut;

void main() {
  float t = position.y;
  float side = position.x;
  float phase = aVar.w;
  // cut by the scythe: a stub of about a sixth of the blade, each a little different, that grows back
  float stub = cutAt(aRoot) / 0.85;
  float L = aDir.z * (1.0 - stub * 0.85 * (0.94 + 0.12 * fract(phase * 13.7)));
  float flex = aVar.z;
  vec2 rest = aDir.xy * aDir.w * L;

  vec4 air = texture2D(uWind, (aRoot - uRect.xy) / uRect.zw); // wind and firefly light in one read
  vec3 w = air.xyz;
  float flutter = sin(uTime * (2.0 + phase * 2.8) + phase * 40.0);
  vec2 wv = w.xy * L * 0.62 * flex + vec2(-w.y, w.x) * flutter * 0.06 * L * (0.4 + w.z);

  vec4 pf = pushAt(aRoot);
  vec2 push = mix(pf.xy, pf.zw, aVar2.y) * (0.7 + 0.6 * flex) * (1.0 - 0.5 * stub);

  // a blade pressed by the hand catches less wind
  vec2 tip = rest + wv * (1.0 - min(1.0, length(push) * 1.6) * 0.6) + push;
  float m = length(tip);
  float mx = L * 0.97;
  if (m > mx) tip *= mx / m;
  float up = sqrt(max(0.0, 1.0 - dot(tip, tip) / (L * L)));

  // the root stays put and the bend grows towards the tip
  vec2 c = rest * t + (tip - rest) * t * t;
  vec2 tang = rest + 2.0 * t * (tip - rest);
  float tl = length(tang);
  vec2 tn = tl > 1e-4 ? tang / tl : aDir.xy;
  // a cut blade ends square instead of in a point
  float wd = aVar.x * uBladeWidth * (0.55 + 0.45 * smoothstep(0.0, 0.3, t)) * (1.0 - pow(t, uBladeFullness) * uTipTaper * (1.0 - 0.75 * stub));
  // each blade curls its own way, most through the middle
  float curl = uBladeCurl * (fract(phase * 23.17) - 0.5) * 0.3 * sin(t * 3.14159) * (0.25 + 0.75 * t) * L;
  vec2 xy = aRoot + c + vec2(-tn.y, tn.x) * (side * wd + curl);
  float z = L * up * t * (1.0 - 0.25 * t) + phase * 0.012;

  vT = t;
  vSide = side;
  vTone = vec3(aVar.y, aVar2.x, step(0.965, fract(phase * 7.31)));
  float bend = length(tip - rest) / L;
  vSheen = clamp(bend * 1.1, 0.0, 1.0) * (0.55 + 0.45 * dot(tn, uLight));
  vCloud = cloudAt(aRoot, uTime);
  vGlow = air.a * (0.35 + 0.65 * t);
  vCut = stub;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(xy, z, 1.0);
}
`
export const GRASS_FRAG = /* glsl */ `
precision highp float;
${GRADE}
varying float vT;
varying float vSide;
varying vec3 vTone;
varying float vSheen;
varying float vCloud;
varying float vGlow;
varying float vCut;
uniform float uBladeBrightness;
uniform float uDry;

void main() {
  vec3 root = vec3(0.035, 0.095, 0.03);
  vec3 mid = vec3(0.13, 0.33, 0.075);
  vec3 tipc = vec3(0.46, 0.67, 0.2);
  vec3 col = mix(root, mid, smoothstep(0.0, 0.5, vT));
  col = mix(col, tipc, smoothstep(0.45, 1.0, vT));

  // each blade sits somewhere between blue-green and yellow-green, and each tuft is lighter or darker
  col = mix(col * vec3(0.72, 0.98, 0.95), col * vec3(1.22, 1.06, 0.62), vTone.x);
  col *= 0.74 + 0.5 * vTone.y;
  col = mix(col, vec3(0.6, 0.53, 0.27) * (0.35 + 0.65 * vT), vTone.z * 0.85);

  // a darker midrib, and the sheen of a blade laid over by the wind
  col *= 0.86 + 0.14 * smoothstep(0.0, 0.5, abs(vSide));
  col += vec3(0.1, 0.13, 0.035) * vSheen * smoothstep(0.15, 1.0, vT);
  // a fresh cut end is pale, like straw; it greens again as the blade grows back
  col = mix(col, vec3(0.66, 0.62, 0.34) * (0.8 + 0.25 * vTone.y), smoothstep(0.6, 1.0, vCut) * smoothstep(0.5, 1.0, vT) * 0.8);
  // The year turning: grass goes to straw from the tips down, and unevenly, since vTone.y differs per tuft.
  if (uDry > 0.0) {
    float straw = uDry * smoothstep(0.1, 0.75, vT) * (0.55 + 0.75 * vTone.y);
    col = mix(col, vec3(0.62, 0.52, 0.29) * (0.7 + 0.5 * vT), clamp(straw, 0.0, 0.95));
  }
  col *= mix(0.66, 1.0, vCloud) * uBladeBrightness;
  gl_FragColor = vec4(lit(col, vGlow), 1.0);
}
`
export const GROUND_VERT = /* glsl */ `
${FIELD_COMMON}
varying vec2 vWorld;
varying float vCloud;
void main() {
  vWorld = position.xy;
  vCloud = cloudAt(position.xy, uTime);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`
export const GROUND_FRAG = /* glsl */ `
precision highp float;
${GRADE}
uniform sampler2D uMask; // the frame's watercolour edge
uniform vec4 uFrame;     // the frame in world units: min.xy, size.xy
varying vec2 vWorld;
varying float vCloud;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  // damp soil, old thatch and leaf litter in the gaps between tufts
  float n = vnoise(vWorld * 2.3) * 0.6 + vnoise(vWorld * 9.0) * 0.4;
  float litter = smoothstep(0.62, 0.8, vnoise(vWorld * 14.0 + 31.0));
  vec3 col = mix(vec3(0.03, 0.06, 0.025), vec3(0.075, 0.1, 0.04), n);
  col = mix(col, vec3(0.16, 0.14, 0.07), litter * 0.5);
  // moss and seedlings where the grass thins
  col = mix(col, vec3(0.07, 0.17, 0.05), smoothstep(0.45, 0.75, vnoise(vWorld * 5.0 + 9.0)) * 0.7);
  vec2 muv = (vWorld - uFrame.xy) / uFrame.zw;
  float m = (muv.x < 0.0 || muv.x > 1.0 || muv.y < 0.0 || muv.y > 1.0) ? 0.0 : texture2D(uMask, muv).a;
  if (m < 0.004) discard;
  // pigment pools towards the edge of the wash
  col *= 0.5 + 0.5 * smoothstep(0.25, 1.0, m);
  // drawn first on an empty canvas, so premultiplied by hand
  gl_FragColor = vec4(grade(col) * m, m);
}
`
export const STEM_VERT = /* glsl */ `
${FIELD_COMMON}
${FLOWER_COMMON}
varying float vT;
varying float vCloud;
varying float vGlow;
void main() {
  float t = position.y;
  float pushed, gust;
  vec2 o = headOffset(pushed, gust);
  float h = flowerHeight();
  float up = sqrt(max(0.0, 1.0 - dot(o, o) / (h * h)));
  vec2 c = o * t * t;
  vec2 tang = length(o) > 1e-4 ? normalize(o) : vec2(1.0, 0.0);
  // clover leaves sit on the ground and need no stem
  float wd = aHead.z > 3.5 ? 0.0 : 0.011 + aHead.y * 0.05;
  vec2 xy = aRoot + c + vec2(-tang.y, tang.x) * position.x * wd;
  vT = t;
  vCloud = cloudAt(aRoot, uTime);
  vGlow = glowAt(xy) * t;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(xy, h * up * t, 1.0);
}
`
export const STEM_FRAG = /* glsl */ `
precision highp float;
${GRADE}
varying float vT;
varying float vCloud;
varying float vGlow;
void main() {
  vec3 col = mix(vec3(0.06, 0.15, 0.045), vec3(0.24, 0.43, 0.13), vT);
  gl_FragColor = vec4(lit(col, vGlow), 1.0);
}
`
export const FLOWER_VERT = /* glsl */ `
${FIELD_COMMON}
${FLOWER_COMMON}
uniform float uShadow; // 1 for the shadow pass
uniform vec2 uLight;
uniform float uShadowLen;
varying float vAge;
varying vec2 vUv;
varying float vType;
varying vec4 vRnd;
varying float vWob;
varying float vCloud;
varying float vTilt;
varying float vGlow;
varying float vEdge;

void main() {
  float pushed, gust;
  vec2 o = headOffset(pushed, gust);
  float h = flowerHeight();
  // cut off: no head until the stem has grown most of the way back
  float shown = smoothstep(0.3, 0.06, flowerCut());
  if (shown < 0.01) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float phase = aRnd.x;
  float tilt = clamp(length(o) / h, 0.0, 0.92);
  vec2 od = length(o) > 1e-4 ? normalize(o) : vec2(1.0, 0.0);

  // the head turns a little on its stem as it is carried, and tips over as the stem bends
  float ang = aHead.w + 0.22 * sin(uTime * (0.7 + phase * 0.6) + phase * 20.0) * (0.3 + gust) + dot(o, vec2(0.7, -0.7)) * 1.4;
  float ca = cos(ang), sa = sin(ang);
  // daisies, buttercups and pinks close up for the night
  float closed = aHead.z < 1.5 || (aHead.z > 2.5 && aHead.z < 3.5) ? 1.0 - 0.42 * uNightV : 1.0;
  vec2 q = vec2(position.x * ca - position.y * sa, position.x * sa + position.y * ca) * aHead.y * closed * shown;
  q -= od * dot(q, od) * (1.0 - sqrt(1.0 - tilt * tilt * 0.72));

  float z = h * sqrt(1.0 - tilt * tilt) + 0.02;
  vec2 xy = aRoot + o + q;
  if (uShadow > 0.5) {
    // the shadow lands on the grass below, away from the light, and spreads a little
    xy = aRoot + o + q * 1.25 - uLight * (0.05 + z * 0.22) * uShadowLen;
    z = min(z - 0.04, 0.16 + z * 0.3);
  }

  vUv = position.xy;
  vType = aHead.z;
  vRnd = aRnd;
  vWob = aHead.z > 3.5 ? 0.0 : 0.012 + min(0.12, pushed * 0.3) + 0.03 * gust;
  vCloud = cloudAt(aRoot, uTime);
  vTilt = tilt;
  vAge = aLean.z;
  // a flower leaning out over the page has no grass under it to shade
  vEdge = min(1.0, length(aLean.xy) * 6.0);
  vGlow = glowAt(aRoot + o);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(xy, z, 1.0);
}
`
export const FLOWER_FRAG = /* glsl */ `
precision highp float;
${GRADE}
uniform float uTime;
uniform float uShadow;
uniform float uShadowAlpha;
varying float vAge;
varying vec2 vUv;
varying float vType;
varying vec4 vRnd;
varying float vWob;
varying float vCloud;
varying float vTilt;
varying float vGlow;
varying float vEdge;

const float TAU = 6.2831853;
float hash1(float n) { return fract(sin(n * 78.233) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

// vAge is the share of this flower's petals that have been knocked off. Each petal has its own place in the
// order they go (and, as the share falls again, come back), growing in as its turn passes.
float regrown(float idx) {
  float h = hash1(idx * 1.7 + vRnd.w * 23.0);
  // stretched a little so that a share of 1 really is every petal, with none left as a stub
  float gone = vAge * 1.1;
  return smoothstep(gone - 0.1, gone, h);
}

// A ring of n petals. Returns the coverage; idx is the petal's number and p runs 0 (its midline) to 1 (the gap).
float petals(float r, float a, float n, float len, float round, float slit, out float idx, out float p) {
  float k = a * n / TAU;
  idx = floor(k);
  p = abs(fract(k) - 0.5) * 2.0;
  float jit = hash1(idx + vRnd.x * 57.0);
  // each petal lifts and settles on its own
  float l = len * (0.9 + 0.1 * jit + vWob * sin(uTime * (5.0 + jit * 4.0) + idx * 2.1 + vRnd.x * 30.0));
  l *= regrown(idx);
  float edge = l * (1.0 - round * p * p * p);
  float cov = smoothstep(edge, edge - 0.07, r);
  return cov * (1.0 - smoothstep(slit, min(1.0, slit + 0.16), p) * smoothstep(0.26, 0.4, r));
}

void main() {
  float r = length(vUv);
  if (uShadow > 0.5) {
    float sh = smoothstep(0.95, 0.25, r) * (vType > 3.5 ? 0.16 : 0.34) * uShadowAlpha * (1.0 - 0.85 * vEdge);
    if (sh < 0.01) discard;
    gl_FragColor = vec4(0.0, 0.02, 0.0, sh);
    return;
  }
  if (r > 1.0) discard;
  float a = atan(vUv.y, vUv.x) + TAU;
  float idx, p, alpha;
  vec3 col;

  if (vType < 0.5) {
    // daisy: many narrow white petals around a yellow disc
    alpha = petals(r, a, vRnd.z, 0.95, 0.3, 0.74, idx, p);
    float jit = hash1(idx + vRnd.x * 91.0);
    col = mix(vec3(0.76, 0.8, 0.72), vec3(0.985, 0.985, 0.955), smoothstep(0.2, 0.7, r)) * (0.92 + 0.08 * jit);
    col -= 0.07 * p * p;
    col = mix(col, vec3(0.98, 0.9, 0.93), vRnd.w * 0.25 * smoothstep(0.5, 1.0, r));
    float disc = smoothstep(0.31, 0.27, r);
    float seeds = hash2(floor(vUv * 16.0));
    vec3 dc = mix(vec3(0.99, 0.8, 0.1), vec3(0.86, 0.55, 0.04), smoothstep(0.04, 0.28, r) * 0.55 + 0.3 * seeds);
    col *= 1.0 - 0.22 * smoothstep(0.45, 0.3, r) * (1.0 - disc);
    col = mix(col, dc, disc);
    alpha = max(alpha, disc);
  } else if (vType < 1.5) {
    // buttercup: five broad glossy petals
    alpha = petals(r, a, 5.0, 0.97, 0.42, 0.9, idx, p);
    col = mix(vec3(0.9, 0.6, 0.03), vec3(1.0, 0.87, 0.16), smoothstep(0.1, 0.75, r));
    col += 0.1 * smoothstep(0.5, 0.0, p) * smoothstep(0.3, 0.7, r);
    float disc = smoothstep(0.22, 0.17, r);
    col = mix(col, vec3(0.72, 0.68, 0.16) * (0.8 + 0.3 * hash2(floor(vUv * 20.0))), disc);
    alpha = max(alpha, disc);
  } else if (vType < 2.5) {
    // a head of small lavender florets
    alpha = 0.0;
    col = vec3(0.0);
    for (int i = 0; i < 7; i++) {
      float fi = float(i);
      float fa = fi * TAU / 6.0 + vRnd.x * 3.0;
      float fr = i == 6 ? 0.0 : 0.56 + 0.06 * sin(fi * 3.1 + vRnd.x * 9.0);
      vec2 c = vec2(cos(fa), sin(fa)) * fr * (1.0 + vWob * 1.5 * sin(uTime * 6.0 + fi * 1.9));
      vec2 d = vUv - c;
      float rr = length(d);
      float aa = atan(d.y, d.x) + fi * 1.3;
      float edge = (0.3 + 0.07 * hash1(fi + vRnd.x * 13.0)) * (0.74 + 0.26 * cos(4.0 * aa)) * (i == 6 ? 1.0 : regrown(fi));
      float cov = smoothstep(edge, edge - 0.07, rr);
      vec3 fc = mix(vec3(0.42, 0.33, 0.7), vec3(0.76, 0.68, 0.95), smoothstep(0.03, 0.3, rr));
      fc = mix(fc, fc * vec3(1.12, 0.9, 1.0), hash1(fi * 3.7 + vRnd.w * 5.0) * 0.6);
      fc = mix(vec3(0.95, 0.88, 0.55), fc, smoothstep(0.02, 0.07, rr));
      col = mix(col, fc, cov);
      alpha = max(alpha, cov);
    }
  } else if (vType < 3.5) {
    // pink: five notched petals, deeper towards the eye
    alpha = petals(r, a, 5.0, 0.99, 0.5, 0.93, idx, p);
    alpha *= 1.0 - smoothstep(0.16, 0.0, p) * smoothstep(0.78, 0.92, r);
    col = mix(vec3(0.74, 0.22, 0.44), vec3(0.97, 0.69, 0.82), smoothstep(0.12, 0.85, r));
    col -= 0.05 * smoothstep(0.5, 0.0, abs(fract(p * 3.0) - 0.5)) * smoothstep(0.7, 0.2, r);
    float disc = smoothstep(0.17, 0.12, r);
    col = mix(col, vec3(0.97, 0.9, 0.6), disc);
    alpha = max(alpha, disc);
  } else {
    // clover: three leaflets, each with its pale chevron
    alpha = petals(r, a, 3.0, 0.98, 0.6, 0.94, idx, p);
    col = mix(vec3(0.07, 0.24, 0.06), vec3(0.17, 0.42, 0.12), smoothstep(0.1, 0.9, r)) * (0.85 + 0.3 * vRnd.w);
    col += 0.09 * smoothstep(0.09, 0.0, abs(r - 0.5 + 0.14 * p));
    col *= 0.82 + 0.18 * smoothstep(0.0, 0.14, p);
  }

  if (alpha < 0.04) discard;
  // the far side of a tipped head falls into shade
  col *= 1.0 - 0.18 * vTilt;
  col *= mix(0.68, 1.0, vCloud);
  gl_FragColor = vec4(lit(col, vGlow), alpha);
}
`
export const WIND_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec4 uRect;
uniform vec4 uAir; // the wind now (set from the script's weather, see scene.ts): direction.xy, strength, and how
                   // banded it is (1: rolling waves; 0: one steady blow)
uniform vec3 uFly[16]; // fireflies: position.xy, brightness
uniform float uNightV;
varying vec2 vUv;
vec3 m289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec2 m289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 permute(vec3 x) { return m289(((x * 34.0) + 1.0) * x); }
float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = m289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

// The wind: xy is the push on a plant (roughly 0..1 along the wind), z its strength alone. Rolling waves are long
// bands lying across the wind that travel with it, several at once, with a faster layer breaking them up; a steady
// blow flattens them into one even push with only the turbulence left in it.
vec3 windField(vec2 p, float t) {
  vec2 d = uAir.xy;
  vec2 n = vec2(-d.y, d.x);
  float along = dot(p, d);
  float across = dot(p, n);
  float broad = snoise(vec2(along * 0.16 - t * 0.34, across * 0.06 + t * 0.02));
  float mid = snoise(vec2(along * 0.42 - t * 0.8, across * 0.2 - t * 0.05) + 17.3);
  float waves = smoothstep(-0.25, 0.75, broad * 0.75 + mid * 0.35);
  float steady = 0.72 + 0.18 * mid;
  float s = uAir.z * (0.1 + 0.9 * mix(steady, waves, uAir.w));
  float turb = snoise(p * 0.8 + vec2(t * 0.5, -t * 0.37));
  return vec3(d * s + n * turb * 0.22 * (0.35 + s), s);
}

void main() {
  vec2 p = uRect.xy + vUv * uRect.zw;
  // the light the fireflies throw on the ground, so the plants only have to read it
  float glow = 0.0;
  if (uNightV >= 0.3) {
    for (int i = 0; i < 16; i++) {
      vec2 d = p - uFly[i].xy;
      glow += uFly[i].z * exp(-dot(d, d) * 2.6);
    }
  }
  gl_FragColor = vec4(windField(p, uTime), glow);
}
`
export const QUAD_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`
export const PUSH_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uPrev;
uniform vec4 uRect;
uniform vec2 uA;      // pointer at the last step
uniform vec2 uB;      // pointer now
uniform vec2 uVel;    // world units a second
uniform float uStrength;
uniform float uRadius;
uniform float uDt;
uniform vec2 uTexel;
uniform float uVortex;  // 0..1 while the pointer is held still
uniform float uVRadius;
uniform vec3 uPuff;     // where a burst went off (the vortex letting go, or a click): xy, and how fresh it is (1 -> 0)
uniform vec2 uPuffShape; // how far its ring runs, and how hard it pushes
varying vec2 vUv;

vec2 target(vec2 p) {
  vec2 ab = uB - uA;
  float h = clamp(dot(p - uA, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
  vec2 d = p - (uA + ab * h);
  float r = length(d);
  float f = exp(-(r * r) / (uRadius * uRadius));
  vec2 radial = r > 1e-4 ? d / r : vec2(0.0);
  float sp = length(uVel);
  vec2 drag = sp > 1e-4 ? uVel / sp * min(sp, 7.0) : vec2(0.0);
  vec2 brush = (radial * 0.34 * f * smoothstep(0.0, 0.3 * uRadius, r) + drag * 0.075 * f) * (1.0 - uVortex);

  // held still: everything leans in towards the pointer and is combed round it
  vec2 dv = p - uB;
  float rv = length(dv);
  vec2 rad = rv > 1e-4 ? dv / rv : vec2(0.0);
  float fv = exp(-(rv * rv) / (uVRadius * uVRadius)) * smoothstep(0.0, 0.22, rv);
  vec2 swirl = (vec2(-rad.y, rad.x) * 0.62 - rad * 0.7) * fv * uVortex;

  // a burst: a ring of wind runs outwards from where it went off
  vec2 dp = p - uPuff.xy;
  float rp = length(dp);
  float ring = uPuffShape.x * (1.25 - uPuff.z);
  vec2 puff = (rp > 1e-4 ? dp / rp : vec2(0.0)) * uPuffShape.y * uPuff.z * exp(-pow((rp - ring) / 0.5, 2.0));

  return (brush + swirl) * uStrength + puff;
}

void main() {
  vec2 p = uRect.xy + vUv * uRect.zw;
  vec4 s = texture2D(uPrev, vUv);
  vec2 T = target(p);
#if MODE == 0
  vec2 o = uTexel * 3.0;
  vec2 around = (texture2D(uPrev, vUv + vec2(o.x, 0.0)).xy + texture2D(uPrev, vUv - vec2(o.x, 0.0)).xy
    + texture2D(uPrev, vUv + vec2(0.0, o.y)).xy + texture2D(uPrev, vUv - vec2(0.0, o.y)).xy) * 0.25;
  vec2 acc = 62.0 * (T - s.xy) - 6.2 * s.zw + 150.0 * (around - s.xy);
  vec2 vel = s.zw + acc * uDt;
  gl_FragColor = vec4(s.xy + vel * uDt, vel);
#else
  float rate = length(T) > length(s.xy) ? 11.0 : 0.85;
  gl_FragColor = vec4(s.xy + (T - s.xy) * (1.0 - exp(-uDt * rate)), 0.0, 1.0);
#endif
}
`
export const SCYTHE_SHAPE = /* glsl */ `
const vec2 BLADE_C = vec2(0.0, 1.35);
const float BLADE_R = 1.5;
const float BLADE_HEEL = -0.42;
const float BLADE_TIP = 0.32;
const vec2 BLADE_PIVOT = vec2(-0.13, -0.09);
float bladeWidth(float u) { return 0.125 * pow(max(0.0, 1.0 - u), 0.6); }
// along: 0 at the heel, 1 at the tip; depth: in from the back of the blade
vec2 bladeAt(vec2 p) {
  vec2 v = p - BLADE_C;
  float phi = atan(v.x, -v.y);
  return vec2((phi - BLADE_HEEL) / (BLADE_TIP - BLADE_HEEL), BLADE_R - length(v));
}
float bladeShape(vec2 p) {
  vec2 a = bladeAt(p);
  float len = BLADE_R * (BLADE_TIP - BLADE_HEEL);
  return max(max(-a.y, a.y - bladeWidth(a.x)), max(-a.x, a.x - 1.0) * len);
}
`
export const CUT_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uPrev;
uniform vec4 uRect;
uniform vec3 uPoseA;  // where the blade cuts.xy, and its angle, a frame ago
uniform vec3 uPoseB;  // and now
uniform float uSize;
uniform float uOn;
uniform float uDt;
uniform vec4 uWater; // where it is being watered.xy, the radius, and how hard, 0 when not
varying vec2 vUv;
${SCYTHE_SHAPE}
void main() {
  vec2 p = uRect.xy + vUv * uRect.zw;
  vec4 s = texture2D(uPrev, vUv);
  float cut = s.r;
  float wait = max(0.0, s.g - uDt);
  if (wait <= 0.0) cut = max(0.0, cut - uDt * (0.006 + 0.085 * cut));
  // Watering: the stubble skips its long wait and grows back in seconds instead of the best part of a minute.
  if (uWater.w > 0.0) {
    float soaked = smoothstep(1.0, 0.15, length(p - uWater.xy) / max(1e-4, uWater.z)) * uWater.w;
    wait = max(0.0, wait - uDt * 14.0 * soaked);
    if (wait <= 0.0) cut = max(0.0, cut - uDt * 0.85 * soaked);
  }
  if (uOn > 0.5) {
    float f = 0.0;
    for (int i = 0; i < 8; i++) {
      vec3 pose = mix(uPoseA, uPoseB, float(i) / 7.0);
      vec2 d = p - pose.xy;
      float c = cos(pose.z), sn = sin(pose.z);
      vec2 local = vec2(d.x * c + d.y * sn, -d.x * sn + d.y * c) / uSize + BLADE_PIVOT;
      f = max(f, smoothstep(0.06, -0.01, bladeShape(local)));
    }
    cut = max(cut, 0.85 * f);
    if (f > 0.3) wait = 8.0;
  }
  gl_FragColor = vec4(cut, wait, 0.0, 1.0);
}
`
export const CLIPPING_VERT = /* glsl */ `
attribute vec4 aC; // position.xy, angle, lift off the ground 0..1
attribute vec4 aD; // length, half width, tone, opacity
attribute vec2 aE; // how dried out 0..1, how edge-on while tumbling 0..1
varying vec2 vUv;
varying vec3 vInfo;
void main() {
  if (aD.w < 0.005) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float near = 1.0 + 0.6 * aC.w;
  vec2 q = vec2(position.x * aD.y * max(0.25, 1.0 - aE.y), position.y * aD.x * 0.5) * near;
  float c = cos(aC.z), s = sin(aC.z);
  vUv = position.xy;
  vInfo = vec3(aD.z, aE.x, aD.w);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(aC.xy + vec2(q.x * c - q.y * s, q.x * s + q.y * c), 0.09 + 1.1 * aC.w, 1.0);
}
`
export const CLIPPING_FRAG = /* glsl */ `
precision highp float;
${GRADE}
varying vec2 vUv;
varying vec3 vInfo;
void main() {
  // square at the cut, narrowing to the blade's own point at the other end
  float y = vUv.y * 0.5 + 0.5;
  if (abs(vUv.x) > 1.0 - smoothstep(0.5, 1.0, y) * 0.9) discard;
  vec3 green = mix(vec3(0.15, 0.34, 0.08), vec3(0.4, 0.6, 0.17), vInfo.x);
  green *= 0.84 + 0.16 * smoothstep(0.0, 0.6, abs(vUv.x));
  // drying to hay as it lies
  vec3 hay = vec3(0.62, 0.56, 0.28) * (0.85 + 0.2 * vInfo.x);
  gl_FragColor = vec4(grade(mix(green, hay, vInfo.y * 0.75)), vInfo.z);
}
`
export const SCYTHE_VERT = /* glsl */ `
uniform vec4 uBlade; // where the blade cuts.xy, its angle, opacity
uniform float uSize;
uniform float uLift; // 0 on the ground, 1 lifted between strokes: a touch nearer, its shadow further off
uniform float uShadow;
uniform vec2 uLight;
uniform float uShadowLen;
varying vec2 vUv;
${SCYTHE_SHAPE}
void main() {
  // the quad covers the blade and the snath behind it
  vec2 local = mix(vec2(-0.95, -1.78), vec2(0.62, 0.22), position.xy * 0.5 + 0.5);
  vec2 q = (local - BLADE_PIVOT) * uSize * (1.0 + 0.06 * uLift);
  float c = cos(uBlade.z), s = sin(uBlade.z);
  vec2 xy = uBlade.xy + vec2(q.x * c - q.y * s, q.x * s + q.y * c);
  if (uShadow > 0.5) xy -= uLight * 0.14 * (1.0 + 1.5 * uLift) * uShadowLen;
  vUv = local;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(xy, uShadow > 0.5 ? 1.9 : 2.0, 1.0);
}
`
export const SCYTHE_FRAG = /* glsl */ `
precision highp float;
${GRADE}
uniform vec4 uBlade;
uniform float uShadow;
uniform float uShadowAlpha;
uniform vec2 uLight;
uniform float uShadowLen;
varying vec2 vUv;
${SCYTHE_SHAPE}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// distance to a segment; k: how far along it, across: which side and how far out (-1..1 of the radius), n: the
// direction "out" on that side
float seg(vec2 p, vec2 a, vec2 b, float r, out float k, out float across, out vec2 n) {
  vec2 ab = b - a;
  k = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
  vec2 d = p - a - ab * k;
  n = normalize(vec2(-ab.y, ab.x));
  across = clamp(dot(d, n) / r, -1.0, 1.0);
  return length(d);
}
void main() {
  vec2 p = vUv;
  float px = 0.006; // about a pixel, for soft edges

  // the steel
  vec2 at = bladeAt(p);
  float steel = smoothstep(px, -px, bladeShape(p));

  // the snath: a gently bent pole from the collar at the heel, back past the hands
  vec2 heel = BLADE_C + BLADE_R * vec2(sin(BLADE_HEEL), -cos(BLADE_HEEL)) + vec2(0.03, 0.04);
  vec2 bend = vec2(-0.74, -0.86);
  vec2 butt = vec2(-0.56, -1.7);
  float k1, k2, x1, x2;
  vec2 n1, n2;
  float d1 = seg(p, heel, bend, 0.03, k1, x1, n1);
  float d2 = seg(p, bend, butt, 0.026, k2, x2, n2);
  bool first = d1 < d2;
  float along = first ? k1 * 0.5 : 0.5 + k2 * 0.5;
  float thick = 0.03 - 0.006 * along;
  float wood = smoothstep(thick + px, thick - px, min(d1, d2));
  float across = first ? x1 : x2;
  vec2 woodN = first ? n1 : n2;
  // the two grips, standing off the snath
  float kg1, kg2, xg1, xg2;
  vec2 ng1, ng2;
  float g1 = seg(p, vec2(-0.735, -0.58), vec2(-0.58, -0.64), 0.024, kg1, xg1, ng1);
  float g2 = seg(p, vec2(-0.63, -1.36), vec2(-0.48, -1.4), 0.024, kg2, xg2, ng2);
  bool gfirst = g1 < g2;
  float grip = smoothstep(0.024 + px, 0.024 - px, min(g1, g2));
  float gx = gfirst ? xg1 : xg2;
  vec2 gN = gfirst ? ng1 : ng2;
  // the iron collar where blade meets snath
  vec2 cd = p - heel;
  float collar = smoothstep(0.05 + px, 0.05 - px, length(cd));

  float a = max(max(steel, wood), max(grip, collar)) * uBlade.w;
  if (a < 0.01) discard;
  if (uShadow > 0.5) {
    gl_FragColor = vec4(0.0, 0.02, 0.0, a * 0.34 * uShadowAlpha);
    return;
  }

  // The scene's sun, in the scythe's own frame: from the side its shadows fall away from, as high in the sky as
  // those shadows are short (the plants' shadows run uLight * uShadowLen the other way).
  float ca = cos(uBlade.z), sa = sin(uBlade.z);
  vec2 l2 = vec2(uLight.x * ca + uLight.y * sa, -uLight.x * sa + uLight.y * ca);
  vec3 sun = normalize(vec3(l2 * 0.55 * uShadowLen, 1.0));
  // a rounded thing seen from above: its surface tips over towards each side
  #define ROUND(n2, x) normalize(vec3((n2) * (x), sqrt(max(0.0, 1.0 - (x) * (x)))))
  #define LIGHT(N) (0.42 + 0.68 * max(0.0, dot(N, sun)))

  // wood: fibrous grain along the pole, a couple of knots, a soft sheen along the lit ridge
  float lenU = along * 2.6;
  float fibre = vnoise(vec2(lenU * 9.0, across * 6.0 + 3.0)) * 0.6 + vnoise(vec2(lenU * 30.0, across * 14.0)) * 0.4;
  vec3 woodc = mix(vec3(0.3, 0.2, 0.11), vec3(0.47, 0.34, 0.19), fibre);
  woodc *= 0.92 + 0.12 * vnoise(vec2(lenU * 2.0, 7.0));
  float knot = max(smoothstep(0.03, 0.0, length(vec2((along - 0.31) * 2.6, across * 0.03))),
                   smoothstep(0.025, 0.0, length(vec2((along - 0.72) * 2.6, (across + 0.3) * 0.03))));
  woodc = mix(woodc, vec3(0.2, 0.13, 0.07), knot * 0.8);
  vec3 wn = ROUND(woodN, across);
  float sheen = pow(max(0.0, dot(reflect(-sun, wn), vec3(0.0, 0.0, 1.0))), 14.0);
  woodc = woodc * LIGHT(wn) + vec3(0.14, 0.12, 0.08) * sheen;
  // grips: darker, worn smooth by hands
  vec3 gn = ROUND(gN, gx);
  vec3 gripc = vec3(0.26, 0.17, 0.09) * LIGHT(gn) + vec3(0.18, 0.15, 0.1) * pow(max(0.0, dot(reflect(-sun, gn), vec3(0.0, 0.0, 1.0))), 20.0);

  // steel: the spine stands up along the back, the flat slopes down to the honed edge; the side turned from the sun
  // picks up a little green from the grass under it
  float w = bladeWidth(at.x);
  float depth = clamp(at.y / max(w, 1e-3), 0.0, 1.0);
  vec2 radial = normalize(p - BLADE_C);
  float slope = depth < 0.2 ? -(1.0 - depth / 0.2) * 0.8 : (depth - 0.2) * 0.35; // ridge, then the bevel
  vec3 sn = normalize(vec3(radial * slope, 1.0));
  float sl = max(0.0, dot(sn, sun));
  vec3 steelc = vec3(0.5, 0.54, 0.57) * (0.45 + 0.7 * sl);
  steelc += vec3(0.05, 0.09, 0.04) * (1.0 - sl);
  steelc += vec3(0.5) * pow(max(0.0, dot(reflect(-sun, sn), vec3(0.0, 0.0, 1.0))), 30.0);
  steelc = mix(steelc, vec3(0.93, 0.95, 0.97), smoothstep(0.75, 0.97, depth) * 0.85);

  // the collar: a ring of dark iron
  float cr = length(cd) / 0.05;
  vec3 cn = normalize(vec3(cd / max(length(cd), 1e-4) * cr, sqrt(max(0.0, 1.0 - cr * cr)) + 0.2));
  vec3 iron = vec3(0.2, 0.21, 0.22) * LIGHT(cn) + vec3(0.03, 0.05, 0.02);

  vec3 outc = woodc;
  outc = mix(outc, gripc, grip);
  outc = mix(outc, steelc, steel);
  outc = mix(outc, iron, collar);
  gl_FragColor = vec4(grade(outc), a);
}
`
export const PETAL_VERT = /* glsl */ `
attribute vec4 aP;   // position.xy, angle, how flat it is to the eye (1 = face on)
attribute vec4 aCol; // colour, size
attribute vec2 aFx;  // opacity, lift off the ground 0..1
varying vec2 vUv;
varying vec3 vCol;
varying float vAlpha;
void main() {
  if (aFx.x < 0.005) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 q = vec2(position.x * 0.55 * max(aP.w, 0.18), position.y) * aCol.a * (1.0 + 0.7 * aFx.y);
  float ca = cos(aP.z), sa = sin(aP.z);
  vUv = position.xy;
  vCol = aCol.rgb * (0.82 + 0.18 * aP.w);
  vAlpha = aFx.x;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(aP.xy + vec2(q.x * ca - q.y * sa, q.x * sa + q.y * ca), 0.3 + 0.9 * aFx.y, 1.0);
}
`
export const PETAL_FRAG = /* glsl */ `
precision highp float;
${GRADE}
varying vec2 vUv;
varying vec3 vCol;
varying float vAlpha;
void main() {
  float a = smoothstep(1.0, 0.78, length(vUv)) * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(grade(vCol * (0.9 + 0.1 * vUv.y)), a);
}
`
export const CRITTER_VERT = /* glsl */ `
attribute vec4 aPos;  // position.xy, height, heading
attribute vec4 aKind; // type (0 butterfly, 1 dragonfly, 2 firefly, 3 bee), wings open 0..1, size, seed
uniform float uShadow;
uniform vec2 uLight;
uniform float uShadowLen;
varying vec2 vUv;
varying vec4 vKind;
void main() {
  float c = cos(aPos.w), s = sin(aPos.w);
  vec2 q = position.xy * aKind.z;
  vec2 xy = aPos.xy + vec2(q.x * c - q.y * s, q.x * s + q.y * c);
  if (uShadow > 0.5) xy -= uLight * (0.05 + aPos.z * 0.34) * uShadowLen;
  vUv = position.xy;
  vKind = aKind;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(xy, uShadow > 0.5 ? 1.6 : 1.8, 1.0);
}
`
export const CRITTER_FRAG = /* glsl */ `
precision highp float;
${GRADE}
uniform float uShadow;
uniform float uShadowAlpha;
varying vec2 vUv;
varying vec4 vKind;
float ell(vec2 p, vec2 c, vec2 r) { return length((p - c) / r); }
void main() {
  vec2 p = vUv;
  float open = vKind.y;
  float seed = vKind.w;
  vec3 col;
  float alpha;
  if (vKind.x < 0.5) {
    // butterfly: wings fold upwards, so from above they narrow
    float ax = abs(p.x) / max(open, 0.14);
    float upper = ell(vec2(ax, p.y), vec2(0.44, 0.24), vec2(0.44, 0.38));
    float lower = ell(vec2(ax, p.y), vec2(0.3, -0.3), vec2(0.31, 0.32));
    float wing = min(upper, lower);
    float body = ell(p, vec2(0.0, 0.0), vec2(0.055, 0.44));
    alpha = max(smoothstep(1.0, 0.9, wing) * step(0.02, ax), smoothstep(1.0, 0.8, body));
    vec3 base = seed < 0.25 ? vec3(0.96, 0.55, 0.1) : seed < 0.5 ? vec3(0.32, 0.56, 0.96) : seed < 0.75 ? vec3(0.98, 0.88, 0.32) : vec3(0.96, 0.96, 0.92);
    col = mix(base * (1.0 + 0.15 * (1.0 - wing)), vec3(0.13, 0.09, 0.06), smoothstep(0.66, 0.92, wing));
    // pale dots along the dark margin
    col = mix(col, vec3(0.97), smoothstep(0.8, 0.86, wing) * smoothstep(0.92, 0.86, wing) * step(0.55, fract(atan(p.y, ax) * 3.2)));
    col *= 0.72 + 0.28 * open;
    col = mix(col, vec3(0.1, 0.08, 0.06), smoothstep(1.0, 0.8, body));
    if (uShadow > 0.5) alpha = max(smoothstep(1.25, 0.5, wing), smoothstep(1.2, 0.6, body)) * 0.3;
  } else if (vKind.x < 1.5) {
    // dragonfly: a long thin body and four glassy wings beating too fast to see
    float ax = abs(p.x);
    float fore = ell(vec2(ax, p.y - ax * 0.14), vec2(0.5, 0.36), vec2(0.47, 0.085));
    float hind = ell(vec2(ax, p.y + ax * 0.1), vec2(0.46, 0.2), vec2(0.44, 0.11));
    float wing = min(fore, hind);
    float tail = max(abs(p.x) / 0.032, abs(p.y + 0.34) / 0.6);
    float body = min(min(tail, ell(p, vec2(0.0, 0.29), vec2(0.075, 0.15))), ell(p, vec2(0.0, 0.5), vec2(0.075, 0.07)));
    float wa = smoothstep(1.0, 0.85, wing) * (0.22 + 0.2 * open);
    float ba = smoothstep(1.0, 0.8, body);
    vec3 bc = (seed < 0.5 ? vec3(0.08, 0.5, 0.58) : vec3(0.72, 0.16, 0.1)) * (0.75 + 0.25 * step(0.5, fract(p.y * 9.0)));
    col = mix(vec3(0.86, 0.93, 1.0), bc, ba);
    alpha = max(wa, ba);
    if (uShadow > 0.5) alpha = max(smoothstep(1.2, 0.6, body) * 0.3, smoothstep(1.1, 0.7, wing) * 0.08);
  } else if (vKind.x > 3.5) {
    // moth: broader, softer wings than a butterfly, held flat, in pale greys that only come out after dark
    float ax = abs(p.x) / max(open, 0.4);
    float fore = ell(vec2(ax, p.y), vec2(0.46, 0.2), vec2(0.5, 0.4));
    float hind = ell(vec2(ax, p.y), vec2(0.34, -0.3), vec2(0.38, 0.3));
    float wing = min(fore, hind);
    float body = ell(p, vec2(0.0, 0.02), vec2(0.085, 0.4));
    alpha = max(smoothstep(1.0, 0.82, wing) * step(0.02, ax), smoothstep(1.0, 0.78, body));
    vec3 base = seed < 0.34 ? vec3(0.82, 0.79, 0.7) : seed < 0.67 ? vec3(0.7, 0.68, 0.66) : vec3(0.86, 0.82, 0.74);
    col = mix(base, base * 0.55, smoothstep(0.45, 0.95, wing));
    // the dusty band across the forewing that catches what light there is
    col = mix(col, base * 1.25, smoothstep(0.62, 0.5, abs(wing - 0.56)) * 0.5);
    col = mix(col, vec3(0.3, 0.27, 0.23), smoothstep(1.0, 0.78, body));
    if (uShadow > 0.5) alpha = max(smoothstep(1.2, 0.55, wing), smoothstep(1.15, 0.6, body)) * 0.22;
  } else if (vKind.x > 2.5) {
    // bee: a round striped body, a dark head, and two wings swept back in a blur
    float ax = abs(p.x);
    float abdomen = ell(p, vec2(0.0, -0.22), vec2(0.3, 0.46));
    float thorax = ell(p, vec2(0.0, 0.3), vec2(0.26, 0.26));
    float head = ell(p, vec2(0.0, 0.62), vec2(0.17, 0.15));
    float body = min(min(abdomen, thorax), head);
    float wing = ell(vec2(ax, p.y + ax * 0.55), vec2(0.5, 0.42), vec2(0.42, 0.17));
    float ba = smoothstep(1.0, 0.82, body);
    float wa = smoothstep(1.0, 0.8, wing) * (0.25 + 0.2 * open);
    // amber with dark bands across the abdomen, a furry gold thorax, a dark head
    vec3 bc = mix(vec3(0.98, 0.72, 0.1), vec3(0.13, 0.09, 0.05), smoothstep(0.42, 0.58, fract(p.y * 3.6 + 0.35)) * step(abdomen, 1.0));
    bc = mix(bc, vec3(0.8, 0.58, 0.12), step(thorax, 1.0) * 0.85);
    bc = mix(bc, vec3(0.12, 0.09, 0.06), step(head, 1.0));
    bc *= 1.0 - 0.3 * smoothstep(0.5, 1.0, body); // rounded off towards the edge
    col = mix(vec3(0.9, 0.94, 1.0), bc, ba);
    alpha = max(wa, ba);
    if (uShadow > 0.5) alpha = max(smoothstep(1.25, 0.6, body) * 0.3, smoothstep(1.1, 0.7, wing) * 0.06);
  } else {
    if (uShadow > 0.5) discard;
    float r = length(p);
    alpha = (exp(-r * r * 7.0) * 0.85 + exp(-r * r * 60.0)) * open;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(vec3(0.82, 1.0, 0.38), min(1.0, alpha));
    return;
  }
  if (alpha < 0.01) discard;
  if (uShadow > 0.5) {
    gl_FragColor = vec4(0.0, 0.02, 0.0, alpha * uShadowAlpha);
    return;
  }
  gl_FragColor = vec4(grade(col), alpha);
}
`
export const SWIRL_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uScene;
uniform vec2 uCentre;   // in uv
uniform float uAspect;  // width / height
uniform float uReach;   // the vortex's radius, in screen heights
uniform float uAmount;  // 0..1
varying vec2 vUv;
void main() {
  vec2 d = (vUv - uCentre) * vec2(uAspect, 1.0);
  float r = length(d) / uReach;
  float w = uAmount * exp(-r * r * 1.3) * smoothstep(0.0, 0.12, r);
  if (w < 0.02) {
    gl_FragColor = texture2D(uScene, vUv);
    return;
  }
  // further round, in angle, the nearer the middle: the air there is going fastest
  // a light smear: enough to feel the air moving, not enough to lose what is in it
  float arc = w * 0.06 / (0.4 + r);
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 9; i++) {
    float t = (float(i) / 8.0 - 0.5) * arc;
    float c = cos(t), s = sin(t);
    // turning and drawing in at once, so the smear lies along a spiral and not a circle
    vec2 p = vec2(d.x * c - d.y * s, d.x * s + d.y * c) * (1.0 - t * 1.1);
    acc += texture2D(uScene, uCentre + p / vec2(uAspect, 1.0));
  }
  gl_FragColor = acc / 9.0;
}
`
