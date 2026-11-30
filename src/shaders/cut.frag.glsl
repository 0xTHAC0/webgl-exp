precision highp float;

uniform sampler2D uPrev;
uniform vec4 uRect;
uniform vec3 uPoseA;  // scythe blade: xy, angle (last frame)
uniform vec3 uPoseB;  // scythe blade: xy, angle (now)
uniform float uSize;
uniform float uOn;
uniform float uDt;
varying vec2 vUv;

// Blade SDF constants
const vec2 BLADE_C    = vec2(0.0, 1.35);
const float BLADE_R   = 1.5;
const float BLADE_HEEL = -0.42;
const float BLADE_TIP  =  0.32;
const vec2 BLADE_PIVOT = vec2(-0.13, -0.09);

float bladeWidth(float u) { return 0.125 * pow(max(0.0, 1.0-u), 0.6); }
vec2 bladeAt(vec2 p) {
  vec2 v = p - BLADE_C;
  float phi = atan(v.x, -v.y);
  return vec2((phi-BLADE_HEEL)/(BLADE_TIP-BLADE_HEEL), BLADE_R-length(v));
}
float bladeShape(vec2 p) {
  vec2 a = bladeAt(p);
  float len = BLADE_R*(BLADE_TIP-BLADE_HEEL);
  return max(max(-a.y, a.y-bladeWidth(a.x)), max(-a.x, a.x-1.0)*len);
}

void main() {
  vec2 p = uRect.xy + vUv * uRect.zw;
  vec4 s = texture2D(uPrev, vUv);
  float cut  = s.r;
  float wait = max(0.0, s.g - uDt);
  vec2 collapse = s.ba;
  if (wait <= 0.0) {
    cut = max(0.0, cut - uDt*(0.006 + 0.085*cut));
    collapse *= exp(-uDt * 0.5);
  }
  if (uOn > 0.5) {
    float f = 0.0;
    for (int i = 0; i < 8; i++) {
      vec3 pose = mix(uPoseA, uPoseB, float(i)/7.0);
      vec2 d = p - pose.xy;
      float c = cos(pose.z), sn = sin(pose.z);
      vec2 local = vec2(d.x*c+d.y*sn, -d.x*sn+d.y*c)/uSize + BLADE_PIVOT;
      f = max(f, smoothstep(0.06, -0.01, bladeShape(local)));
    }
    cut = max(cut, 0.85*f);
    vec2 sweep = normalize(uPoseB.xy - uPoseA.xy + vec2(0.0001, 0.0));
    collapse = mix(collapse, sweep, smoothstep(0.1, 0.7, f));
    if (f > 0.3) wait = 8.0;
  }
  gl_FragColor = vec4(cut, wait, collapse);
}
