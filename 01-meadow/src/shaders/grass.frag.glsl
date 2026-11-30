precision highp float;

varying vec3 vColor;
varying float vAlpha;
varying vec2 vLocalUv;
varying vec3 vBladeData;
uniform float uLayer;
uniform float uShadow;

void main() {
  float along = vLocalUv.x;
  float lance = pow(max(0.0, 1.0 - along), mix(0.74, 0.92, clamp(uLayer, 0.0, 1.0)));
  float width = lance * mix(0.62, 1.0, smoothstep(0.0, 0.18, along));
  if (abs(vLocalUv.y) > width) discard;
  float edge = smoothstep(width, max(0.0, width - 0.12), abs(vLocalUv.y));
  float alpha = vAlpha * edge;
  if (alpha < 0.015) discard;
  float layer = clamp(uLayer, 0.0, 1.0);
  float rib = smoothstep(mix(0.08, 0.18, layer), 0.0, abs(vLocalUv.y));
  float rootToTip = smoothstep(0.03, 0.96, along);
  float rootShade = mix(0.58, 1.03, smoothstep(0.0, 0.24, along));
  float tipLight = mix(0.96, 1.18, rootToTip) + (vBladeData.x - 0.5) * 0.13;
  float edgeShade = mix(0.72, 1.02, smoothstep(width, width * 0.22, abs(vLocalUv.y)));
  float vein = sin((along * 9.0 + vBladeData.y * 12.7) * 3.14159) * 0.018;
  vec3 color = vColor * rootShade * tipLight * edgeShade;
  color += rib * mix(0.028, 0.10, layer) + vein;
  // A rare dry plant warms progressively toward its tips instead of becoming
  // a uniformly brown blade.
  color = mix(color, color * vec3(1.15, 0.81, 0.43), vBladeData.z * rootToTip * 0.34);
  if (uShadow > 0.5) color = vColor;
  gl_FragColor = vec4(color, alpha);
}
