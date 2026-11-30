precision highp float;

varying vec2 vUv;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0)), f.x), f.y);
}

void main() {
  float broad = valueNoise(vUv * vec2(4.0, 3.2));
  float fine = valueNoise(vUv * vec2(19.0, 14.0));
  vec3 soil = mix(vec3(0.018, 0.045, 0.018), vec3(0.045, 0.12, 0.035), broad);
  soil += vec3(0.010, 0.030, 0.008) * fine;
  gl_FragColor = vec4(soil, 1.0);
}
