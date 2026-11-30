precision highp float;

varying vec3 vColor;
varying float vAlpha;
varying vec2 vLocalUv;
varying vec3 vBladeData;
uniform float uLayer;
uniform float uShadow;
uniform float uBladeFullness;
uniform float uTipTaper;

void main() {
  float along = vLocalUv.x;
  float lance = pow(max(0.0, 1.0 - along), uBladeFullness);
  lance *= 1.0 - smoothstep(uTipTaper, 1.0, along) * 0.74;
  float width = lance * mix(0.62, 1.0, smoothstep(0.0, 0.18, along));
  if (abs(vLocalUv.y) > width) discard;
  float edge = smoothstep(width, max(0.0, width - 0.075), abs(vLocalUv.y));
  float alpha = vAlpha * edge;
  if (alpha < 0.015) discard;
  float layer = clamp(uLayer, 0.0, 1.0);
  float rib = smoothstep(mix(0.08, 0.18, layer), 0.0, abs(vLocalUv.y));
  float rootToTip = smoothstep(0.03, 0.96, along);
  float rootShade = mix(0.58, 1.03, smoothstep(0.0, 0.24, along));
  float tipLight = mix(0.99, 1.22, rootToTip) + (vBladeData.x - 0.5) * 0.13;
  float edgeShade = mix(0.72, 1.02, smoothstep(width, width * 0.22, abs(vLocalUv.y)));
  float vein = sin((along * 9.0 + vBladeData.y * 12.7) * 3.14159) * 0.018;
  vec3 color = vColor * rootShade * tipLight * edgeShade;
  // A three-zone pigment ramp makes each leaf read as living material: a
  // cool, shaded base; a luminous green photosynthetic centre; and a subtly
  // warmer, sun-catching tip. The seed keeps siblings related, not identical.
  float middle = sin(rootToTip * 3.14159);
  vec3 rootTint = vec3(0.62, 0.84, 0.50);
  vec3 middleTint = vec3(1.12, 1.30, 0.64);
  vec3 tipTint = vec3(1.04, 1.18, 0.46);
  color *= mix(rootTint, middleTint, smoothstep(0.03, 0.48, rootToTip));
  color *= mix(vec3(1.0), tipTint, smoothstep(0.62, 1.0, rootToTip));
  color *= 0.94 + middle * 0.10 + (vBladeData.x - 0.5) * 0.05;
  color += rib * mix(0.028, 0.10, layer) + vein;
  // A rare dry plant warms progressively toward its tips instead of becoming
  // a uniformly brown blade.
  color = mix(color, color * vec3(1.15, 0.81, 0.43), vBladeData.z * rootToTip * 0.34);
  if (uShadow > 0.5) color = vColor;
  gl_FragColor = vec4(color, alpha);
}
