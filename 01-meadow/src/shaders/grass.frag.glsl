precision highp float;

varying vec3 vColor;
varying float vAlpha;
varying vec2 vLocalUv;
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
  float rib = smoothstep(mix(0.08, 0.18, clamp(uLayer, 0.0, 1.0)), 0.0, abs(vLocalUv.y));
  vec3 color = uShadow > 0.5 ? vColor : vColor + rib * mix(0.035, 0.13, clamp(uLayer, 0.0, 1.0));
  gl_FragColor = vec4(color, alpha);
}
