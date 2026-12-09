import assert from 'node:assert/strict'
import { test } from 'node:test'
import CanvasKitInit from 'canvaskit-wasm'
import { premultipliedImage } from '../src/render/pixels.ts'

// Thin white strokes on transparent, drawn a seventh of their size on orange: what the
// "POWERED BY" over the Strava mark is. 30% white over the orange is what should come out.
test('thin white detail drawn small stays white, not grey', async () => {
  const ck = await CanvasKitInit()
  const W = 2048, H = 280, d = new Uint8Array(W * H * 4)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x % 20 < 6) d.fill(255, (y * W + x) * 4, (y * W + x) * 4 + 4)
  const img = premultipliedImage(ck, d, W, H), s = ck.MakeSurface(300, 40)!, c = s.getCanvas()
  c.clear(ck.Color(252, 76, 2, 1))
  c.drawImageRectOptions(img, ck.XYWHRect(0, 0, W, H), ck.XYWHRect(0, 0, W / 7, H / 7), ck.FilterMode.Linear, ck.MipmapMode.Linear, new ck.Paint())
  const px = c.readPixels(0, 0, { width: 300, height: 40, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB })!
  const mean = [0, 1, 2].map(k => { let t = 0; for (let x = 10; x < 280; x++) t += px[(20 * 300 + x) * 4 + k]!; return t / 270 })
  const want = [252, 76, 2].map(v => 0.3 * 255 + 0.7 * v)
  // Unpremultiplied, this read 219, 96, 44: darker than the board under it.
  mean.forEach((v, k) => assert.ok(Math.abs(v - want[k]!) < 4, `channel ${k}: ${v} against ${want[k]}`))
  // Half-transparent pixels are scaled, opaque ones left alone.
  const p = new Uint8Array([200, 100, 50, 128, 10, 20, 30, 255]); premultipliedImage(ck, p, 2, 1).delete()
  assert.deepEqual([...p], [100, 50, 25, 128, 10, 20, 30, 255])
  img.delete(); s.delete()
})
