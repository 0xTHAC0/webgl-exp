precision highp float;

varying vec2  vUv;
varying float vType;
varying float vSeed;
varying float vAlpha;
varying float vVariant;
varying float vCut;

float petals(float r, float a, float n, float rOuter, float rInner, float pinch, float idx, float p) {
  float petal = abs(fract(a*n/(6.2832)+0.5+p)-0.5)*2.0;
  petal = smoothstep(1.0, pinch, petal);
  float shape = smoothstep(rOuter, rInner, r) * petal;
  return shape;
}

void main() {
  vec2 p = vUv;
  float r = length(p);
  float a = atan(p.y, p.x);
  float idx = vSeed;

  vec3 col = vec3(0.0);
  float alpha = 0.0;

  int t = int(vType + 0.5);

  if (t == 0) {
    // Daisy: white petals, yellow disc
    alpha = petals(r, a, 13.0, 0.95, 0.4, 0.88, idx, 0.0);
    col = mix(vec3(1.0, 1.0, 0.98), vec3(0.95, 0.9, 0.7), smoothstep(0.1, 0.9, r));
    float disc = smoothstep(0.22, 0.14, r);
    col = mix(col, vec3(1.0, 0.85, 0.1), disc);
    alpha = max(alpha, disc);
  } else if (t == 1) {
    // Buttercup: 5 yellow petals
    alpha = petals(r, a, 5.0, 0.90, 0.35, 0.90, idx, vVariant);
    col = vec3(0.98, 0.84, 0.08);
    col = mix(col, vec3(0.9, 0.7, 0.05), smoothstep(0.0, 0.8, r));
    float disc = smoothstep(0.18, 0.10, r);
    col = mix(col, vec3(0.5, 0.35, 0.05), disc);
    alpha = max(alpha, disc);
  } else if (t == 2) {
    // Lavender: small clusters of purple
    float cluster = 0.0;
    for (int i = 0; i < 7; i++) {
      float ang = float(i) * 0.898 + idx * 6.28;
      vec2 off = vec2(cos(ang), sin(ang)) * 0.45;
      float rr = length(p - off * 0.6);
      cluster = max(cluster, smoothstep(0.28, 0.14, rr));
    }
    alpha = cluster;
    col = mix(vec3(0.45, 0.25, 0.75), vec3(0.7, 0.5, 0.95), length(p));
  } else if (t == 3) {
    // Pink: five notched petals
    alpha = petals(r, a, 5.0, 0.99, 0.5, 0.93, idx, vVariant);
    alpha *= 1.0 - smoothstep(0.16, 0.0, vUv.y) * smoothstep(0.78, 0.92, r);
    col = mix(vec3(0.74, 0.22, 0.44), vec3(0.97, 0.69, 0.82), smoothstep(0.12, 0.85, r));
    float disc = smoothstep(0.17, 0.12, r);
    col = mix(col, vec3(0.97, 0.9, 0.6), disc);
    alpha = max(alpha, disc);
  } else {
    // Clover: three leaflets
    alpha = petals(r, a, 3.0, 0.82, 0.38, 0.90, idx, vVariant);
    col = mix(vec3(0.07, 0.24, 0.06), vec3(0.17, 0.42, 0.12), smoothstep(0.1, 0.9, r));
    col += 0.09 * smoothstep(0.09, 0.0, abs(r - 0.5 + 0.14 * vUv.y));
  }

  alpha *= 1.0 - vCut * 0.96;
  if (alpha < 0.04) discard;
  gl_FragColor = vec4(col * vAlpha, alpha * vAlpha);
}
