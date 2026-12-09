// A picture handed to Skia as premultiplied pixels, which is what its mipmaps need.

import type { CanvasKit, Image } from 'canvaskit-wasm'

/**
 * `MakeImageFromCanvasImageSource` makes an UNPREMULTIPLIED image, and Skia builds the mipmaps of one
 * by averaging its colours as they are, transparent pixels' black included. So a thin white stroke drawn
 * a seventh of its size came out grey and see-through: the "POWERED BY" over the Strava mark read as
 * hollow letters at 1024 and nearly vanished at 512. Premultiplied, the average is the right one.
 * `rgba` is straight RGBA, as getImageData gives it, and is changed in place.
 */
export function premultipliedImage(ck: CanvasKit, rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): Image {
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3]!
    if (a === 255) continue
    rgba[i] = Math.round(rgba[i]! * a / 255); rgba[i + 1] = Math.round(rgba[i + 1]! * a / 255); rgba[i + 2] = Math.round(rgba[i + 2]! * a / 255)
  }
  const img = ck.MakeImage({ width, height, alphaType: ck.AlphaType.Premul, colorType: ck.ColorType.RGBA_8888, colorSpace: ck.ColorSpace.SRGB }, rgba, 4 * width)
  if (!img) throw new Error('the picture could not be made')
  return img
}
