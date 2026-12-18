// Halftone: a layer drawn as a grid of dots, each as big as the layer is solid under it, getting smaller one way.

import type { CanvasKit, RuntimeEffect } from 'canvaskit-wasm'

const SKSL = `
uniform shader picture;
uniform float4 grid;   // left, top of the box, and the pitch; and a pixel, in points
uniform float4 fade;   // the way they shrink, where that starts and ends along it
uniform float amount;  // how much smaller they get at the far end

half4 main(float2 at) {
  float pitch = grid.z;
  float2 cell = floor((at - grid.xy) / pitch);
  float2 mid = grid.xy + (cell + 0.5) * pitch;
  // How much of the cell is covered, and its colour, from nine looks across it.
  half4 sum = half4(0);
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) sum += picture.eval(mid + float2(i, j) * pitch / 3);
  sum /= 9;
  if (sum.a <= 0.002) return half4(0);
  float t = clamp((dot(mid, fade.xy) - fade.z) / max(fade.w - fade.z, 0.0001), 0, 1);
  // A dot's area is the share covered: a full cell's dot nearly touches its neighbours.
  float r = pitch * 0.5 * sqrt(float(sum.a)) * (1 - amount * t);
  float edge = clamp((r - length(at - mid)) / grid.w + 0.5, 0, 1);
  return half4(sum.rgb / sum.a, 1) * half(edge);
}`

export function halftoneEffect(ck: CanvasKit): RuntimeEffect {
  let why = ''
  return ck.RuntimeEffect.Make(SKSL, e => { why = e }) ?? (() => { throw new Error(why) })()
}

/** For a box w by h centred on the origin: dots `size` apart, shrinking towards `angle` (0 right, 90 down) by `amount`. */
export function halftoneUniforms(w: number, h: number, size: number, angle: number, amount: number, pixel: number): number[] {
  const a = angle * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a), reach = (Math.abs(dx) * w + Math.abs(dy) * h) / 2
  return [-w / 2, -h / 2, Math.max(size, 1), pixel, dx, dy, -reach, reach, amount]
}
