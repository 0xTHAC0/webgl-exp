// An independent oracle for the CPU noise in src/meadow/noise.js.
//
// These functions are literal, line-by-line transliterations of the GLSL in src/meadow/shaders.js: vectors are spelled
// out as arrays, every intermediate is kept, and nothing is folded or pre-computed. The versions in noise.js are hand
// optimised instead, so comparing the two catches the real risk — the CPU copy quietly drifting away from the shader
// the GPU actually runs, which would make the wind the simulation reads differ from the wind it draws.

// vec2/vec3 m289(x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
const m289 = (x) => x.map((v) => v - Math.floor(v * (1 / 289)) * 289)

// vec3 permute(vec3 x) { return m289(((x * 34.0) + 1.0) * x); }
const permute = (x) => m289(x.map((v) => (v * 34 + 1) * v))

const dot2 = (a, b) => a[0] * b[0] + a[1] * b[1]

/** `snoise(vec2 v)` from FIELD_COMMON, transliterated. */
export function snoise(vx, vy) {
  const C = [0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439]
  const v = [vx, vy]

  // vec2 i = floor(v + dot(v, C.yy));
  const dotVC = dot2(v, [C[1], C[1]])
  let i = [Math.floor(v[0] + dotVC), Math.floor(v[1] + dotVC)]

  // vec2 x0 = v - i + dot(i, C.xx);
  const dotIC = dot2(i, [C[0], C[0]])
  const x0 = [v[0] - i[0] + dotIC, v[1] - i[1] + dotIC]

  // vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  const i1 = x0[0] > x0[1] ? [1, 0] : [0, 1]

  // vec4 x12 = x0.xyxy + C.xxzz;  x12.xy -= i1;
  const x12 = [x0[0] + C[0], x0[1] + C[0], x0[0] + C[2], x0[1] + C[2]]
  x12[0] -= i1[0]
  x12[1] -= i1[1]

  // i = m289(i);
  i = m289(i)

  // vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  const inner = permute([i[1] + 0, i[1] + i1[1], i[1] + 1])
  const p = permute([inner[0] + i[0] + 0, inner[1] + i[0] + i1[0], inner[2] + i[0] + 1])

  // vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  let m = [
    Math.max(0.5 - dot2(x0, x0), 0),
    Math.max(0.5 - dot2([x12[0], x12[1]], [x12[0], x12[1]]), 0),
    Math.max(0.5 - dot2([x12[2], x12[3]], [x12[2], x12[3]]), 0),
  ]

  // m = m * m;  m = m * m;
  m = m.map((q) => q * q)
  m = m.map((q) => q * q)

  // vec3 x = 2.0 * fract(p * C.www) - 1.0;
  const x = p.map((q) => {
    const f = q * C[3]
    return 2 * (f - Math.floor(f)) - 1
  })

  // vec3 h = abs(x) - 0.5;  vec3 ox = floor(x + 0.5);  vec3 a0 = x - ox;
  const h = x.map((q) => Math.abs(q) - 0.5)
  const ox = x.map((q) => Math.floor(q + 0.5))
  const a0 = x.map((q, k) => q - ox[k])

  // m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  m = m.map((q, k) => q * (1.79284291400159 - 0.85373472095314 * (a0[k] * a0[k] + h[k] * h[k])))

  // g.x = a0.x * x0.x + h.x * x0.y;  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  const g = [
    a0[0] * x0[0] + h[0] * x0[1],
    a0[1] * x12[0] + h[1] * x12[1],
    a0[2] * x12[2] + h[2] * x12[3],
  ]

  // return 130.0 * dot(m, g);
  return 130 * (m[0] * g[0] + m[1] * g[1] + m[2] * g[2])
}
