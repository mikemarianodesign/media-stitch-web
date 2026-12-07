// A picture's colours: first the green screen comes out, then the tint says what colour it is, then the dials adjust that.

import type { CanvasKit, RuntimeEffect } from 'canvaskit-wasm'
import { rgba } from '../core/keyframes.ts'
import { ADJUST, GREEN, TINTS, type Layer } from '../core/model.ts'

const SKSL = `
uniform shader picture;
uniform float4 screen;   // colour, and 1 if there is one
uniform float4 key;      // reach, soft, spill
uniform float4 tint;     // colour, and how much
uniform float4 dials;    // tint mode, exposure, contrast, saturation
uniform float4 more;     // warmth, hue

float luma(float3 c) { return dot(c, float3(0.299, 0.587, 0.114)); }
float2 chroma(float3 c) { float y = luma(c); return float2((c.b - y) * 0.564, (c.r - y) * 0.713); }
float3 colour(float y, float2 c) { return float3(y + 1.403 * c.y, y - 0.344 * c.x - 0.714 * c.y, y + 1.773 * c.x); }

// As bright as it was: pulled towards grey rather than clipped, which would change its hue.
float3 inside(float3 c) {
  float y = luma(c), lo = min(c.r, min(c.g, c.b)), hi = max(c.r, max(c.g, c.b));
  if (lo < 0) c = y + (c - y) * y / max(y - lo, 0.0001);
  if (hi > 1) c = y + (c - y) * (1 - y) / max(hi - y, 0.0001);
  return c;
}
float3 tinted(float3 c) {
  float3 t = tint.rgb;
  if (dials.x < 0.5) return t;
  if (dials.x < 1.5) return inside(t + luma(c) - luma(t));
  if (dials.x < 2.5) return c * t;
  if (dials.x < 3.5) return 1 - (1 - c) * (1 - t);
  return mix(2 * c * t, 1 - 2 * (1 - c) * (1 - t), step(0.5, c));
}

half4 main(float2 at) {
  float4 p = picture.eval(at);
  float a = p.a;
  if (a <= 0) return half4(0);
  float3 c = p.rgb / a;

  if (screen.a > 0.5) {
    float2 k = chroma(screen.rgb);
    float strength = length(k);
    if (strength > 0.04) {
      // How much of the screen's own colour is in it, over any other colour. A shadow on the screen has the same hue and less of it.
      float2 way = k / strength, have = chroma(c);
      float along = dot(have, way), across = abs(have.x * way.y - have.y * way.x);
      float hi = max(1 - key.x, 0.02), lo = max(hi - key.y, 0);
      a *= 1 - smoothstep(min(lo, hi - 0.01), hi, (along - across) / strength);
      c = colour(luma(c), have - way * max(along - across, 0) * key.z);
    } else {
      // A white or a black screen has no hue to find.
      float d = distance(c, screen.rgb), lo = key.x * 0.4;
      a *= smoothstep(lo, lo + max(key.y * 0.4, 0.01), d);
    }
  }
  if (tint.a > 0) c = mix(c, tinted(clamp(c, 0, 1)), tint.a);

  c *= exp2(dials.y * 2);
  c = (c - 0.5) * (1 + dials.z) + 0.5;
  c = mix(float3(luma(c)), c, 1 + dials.w);
  c *= float3(1 + more.x * 0.25, 1, 1 - more.x * 0.25);
  if (abs(more.y) > 0.01) {
    float h = radians(more.y), s = sin(h), o = cos(h);
    float2 q = chroma(c);
    c = colour(luma(c), float2(q.x * o - q.y * s, q.x * s + q.y * o));
  }
  c = clamp(c, 0, 1);
  return half4(half3(c * a), half(a));
}`

export function colorEffect(ck: CanvasKit): RuntimeEffect {
  let why = ''
  return ck.RuntimeEffect.Make(SKSL, e => { why = e }) ?? (() => { throw new Error(why) })()
}
/** Whether there is anything to do, since most pictures are drawn as they are. */
export const recoloured = (l: Layer) => !!l.greenScreen || (!!l.tint && l.tintAmount > 0) || ADJUST.some(p => l[p] !== 0)

export function colorUniforms(l: Layer): number[] {
  const of = (hex: string) => rgba(hex).slice(0, 3).map(v => v / 255), g = l.greenScreen ?? GREEN
  return [...of(g.color), l.greenScreen ? 1 : 0, g.reach, g.soft, g.spill, 0, ...of(l.tint?.color ?? '#000'), l.tint ? l.tintAmount : 0,
    l.tint ? TINTS.indexOf(l.tint.mode) : 0, l.exposure, l.contrast, l.saturation, l.warmth, l.hue, 0, 0]
}
