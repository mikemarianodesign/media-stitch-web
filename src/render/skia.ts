// The one renderer. The canvas, get_screenshot and the MP4 all call drawBoard, so they
// cannot disagree. If a board must be drawn some new way, add to this; never fork it.

import type { Canvas, CanvasKit, Image, Paint, Paragraph, Path, PathBuilder, RuntimeEffect, Surface, TypefaceFontProvider } from 'canvaskit-wasm'
import { inverse, matrix, sliced, through, tilted, uncropped } from '../core/geometry.ts'
import { scene } from '../core/frames.ts'
import { rgba } from '../core/keyframes.ts'
import { colorEffect, colorUniforms, recoloured } from './color.ts'
import { halftoneEffect, halftoneUniforms } from './halftone.ts'
import { childIndex, isVisible, type Board, type Fill, type Layer } from '../core/model.ts'

export interface Assets {
  image(layer: Layer): Image | undefined
  /** The clip's frame for the moment being drawn. */
  frame(layer: Layer): HTMLCanvasElement | OffscreenCanvas | undefined
}

/** The stretches of an outline to draw, as fractions of the way round: the part from `from` to `to` (past 1 it goes on from
 *  the start, on a closed one), cut into dashes. Round a closed outline the dashes are stretched a little so a whole number of
 *  them fit, starting at its start, so a ring has no odd one at twelve o'clock and two rings with the same dash line up. */
export function pieces(from: number, to: number, dash: [number, number] | null, length: number, closed: boolean): [number, number][] {
  if (!(to > from) || !(length > 0)) return []
  if (closed && to - from >= 1) { from = 0; to = 1 }
  if (closed) { const k = Math.floor(from); from -= k; to -= k }
  else { from = Math.max(from, 0); to = Math.min(to, 1) }
  if (!dash || dash[0] <= 0) return [[from, to]]
  const period = dash[0] + Math.max(dash[1], 0), n = closed ? Math.max(1, Math.round(length / period)) : length / period
  const on = dash[0] / period / n, out: [number, number][] = []
  for (let i = Math.floor(from * n); i / n < to && out.length < 5000; i++) {
    const a = Math.max(i / n, from), b = Math.min(i / n + on, to)
    if (b > a) out.push([a, b])
  }
  return out
}

/** Skia objects live in wasm memory and are not collected: everything made for a frame is freed after it. */
class Scope {
  private made: { delete(): void }[] = []
  keep<T extends { delete(): void }>(x: T): T { this.made.push(x); return x }
  free() { for (const x of this.made) x.delete(); this.made = [] }
}

export class Renderer {
  readonly ck: CanvasKit
  private fonts: TypefaceFontProvider
  private recolour: RuntimeEffect
  private halftone: RuntimeEffect
  readonly families = new Set<string>()

  constructor(ck: CanvasKit) {
    this.ck = ck
    this.recolour = colorEffect(ck)
    this.halftone = halftoneEffect(ck)
    this.fonts = ck.TypefaceFontProvider.Make()
  }

  addFont(family: string, data: ArrayBuffer) {
    this.fonts.registerFont(data, family)
    this.families.add(family)
    this.sizes.clear()
  }

  /** `scale` is pixels per board point; `at` is where the board's corner goes, on a surface that shows more than the board; `over` leaves what is on it already; `bare` draws no background, for a layer exported on its own. */
  drawBoard(surface: Surface, board: Board, t: number, assets: Assets, scale: number, cropping?: string | null, at?: [number, number], over = false, bare = false) {
    const s = new Scope()
    const canvas = surface.getCanvas()
    canvas.save()
    if (!over) canvas.clear(at || bare ? this.ck.TRANSPARENT : this.ck.BLACK)
    if (at) canvas.translate(at[0], at[1])
    canvas.scale(scale, scale)
    const bounds = this.ck.XYWHRect(0, 0, board.width, board.height)
    canvas.clipRect(bounds, this.ck.ClipOp.Intersect, false)
    if (!bare) {
      if (at) canvas.drawRect(bounds, this.paint(s, '#000000', 1, 1, 0, 0))
      canvas.drawRect(bounds, this.paint(s, board.background, board.width, board.height, 0, 0))
    }
    // On a canvas showing several boards, a layer of its own, so only this board is seen through frosted glass.
    const apart = over && board.layers.some(l => l.backgroundBlur || l.keys.some(k => k.values.backgroundBlur))
    if (apart) { canvas.saveLayer(undefined, bounds); canvas.drawRect(bounds, this.paint(s, '#000000', 1, 1, 0, 0)); canvas.drawRect(bounds, this.paint(s, board.background, board.width, board.height, 0, 0)) }
    const all = scene(board, t, this.textSize), kids = childIndex(board.layers)
    this.soft = new Set()
    for (const l of all.values()) if (l.blur > 0.05 || l.shadow || l.backgroundBlur > 0.05 || (l.revealStyle === 'blur' && l.reveal < 1))
      for (let x: Layer | undefined = l; x && !this.soft.has(x.id); x = x.parent ? all.get(x.parent) : undefined) this.soft.add(x.id)
    const inside = (id: string | null, canvas: Canvas) => { for (const raw of kids.get(id) ?? []) {
      if (raw.type === 'audio' || !isVisible(raw, board, t)) continue
      const l = all.get(raw.id)!
      // While a picture is being cropped, all of it shows faintly behind the part that is kept.
      if (raw.id === cropping) this.drawLayer(s, surface, canvas, { ...l, ...uncropped(l), opacity: 0.3, shadow: null, stroke: null, blur: 0, cornerRadius: 0 }, assets, () => {})
      this.drawLayer(s, surface, canvas, l, assets, c => inside(l.id, c))
    } }
    inside(null, canvas)
    if (apart) canvas.restore()
    canvas.restore()
    surface.flush()
    s.free()
  }

  /** Layers that blur or cast a shadow, or hold one that does. */
  private soft = new Set<string>()
  /** Pixels to a point on the canvas being drawn on, before whatever it has been scaled by. */
  private density = 1

  /** Skia loses blurs and shadows when they are drawn in steep perspective. So those are drawn flat, and the picture of them is tilted. */
  private drawTilted(s: Scope, surface: Surface, canvas: Canvas, l: Layer, assets: Assets, contents: (c: Canvas) => void) {
    const ck = this.ck, [w, h] = l.size, flat: Layer = { ...l, center: [0, 0], rotation: 0, rotateX: 0, rotateY: 0, scale: 1, blend: 'normal', backgroundBlur: 0 }
    // As sharp as where it comes nearest, as far as that goes.
    const m = [...canvas.getTotalMatrix()], q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => through(m, [x! * w / 2, y! * h / 2])), along = (i: number, j: number) => Math.hypot(q[i]![0] - q[j]![0], q[i]![1] - q[j]![1])
    let k = this.density * Math.max(along(0, 1) / w, along(3, 2) / w, along(0, 3) / h, along(1, 2) / h)
    const was = this.density, recorder = s.keep(new ck.PictureRecorder()), open = l.type === 'frame' && !l.clip && !l.mask, far = Math.max(w, h) + 2000
    this.density = k
    const to = recorder.beginRecording(ck.LTRBRect(-far, -far, far, far), open)
    this.drawLayer(s, surface, to, flat, assets, contents)
    const drawn = s.keep(recorder.finishRecordingAsPicture())
    this.density = was
    const d = l.shadow, edge = l.blur * 3 + 2 + (d ? d.blur * 1.5 + Math.max(Math.abs(d.x), Math.abs(d.y)) : 0) + (l.type === 'text' ? l.fontSize : 0)
    const [x0, y0, x1, y1] = open ? [...drawn.cullRect()] as [number, number, number, number] : [-w / 2 - edge, -h / 2 - edge, w / 2 + edge, h / 2 + edge]
    k = Math.min(k, 4096 / Math.max(x1 - x0, y1 - y0))
    const W = Math.ceil((x1 - x0) * k), H = Math.ceil((y1 - y0) * k)
    if (!(W > 0 && H > 0)) return
    const sheet = s.keep(surface.makeSurface({ ...surface.imageInfo(), width: W, height: H, alphaType: ck.AlphaType.Premul })), c = sheet.getCanvas()
    c.clear(ck.TRANSPARENT)
    c.scale(k, k)
    c.translate(-x0, -y0)
    c.drawPicture(drawn)
    sheet.flush()
    const p = s.keep(new ck.Paint())
    p.setBlendMode(this.blend(l))
    canvas.drawImageRectOptions(s.keep(sheet.makeImageSnapshot()), ck.XYWHRect(0, 0, W, H), ck.XYWHRect(x0, y0, W / k, H / k), ck.FilterMode.Linear, ck.MipmapMode.None, p)
  }
  /** The layer drawn flat, as a picture at the size it will be seen, then shown as dots. */
  private drawHalftone(s: Scope, surface: Surface, canvas: Canvas, l: Layer, assets: Assets, contents: (c: Canvas) => void) {
    const ck = this.ck, [w, h] = l.size, ht = l.halftone!
    const flat: Layer = { ...l, center: [0, 0], rotation: 0, rotateX: 0, rotateY: 0, scale: 1, blend: 'normal', opacity: 1, halftone: null, anchor: [0.5, 0.5] }
    const m = [...canvas.getTotalMatrix()], k0 = this.density * Math.sqrt(Math.abs(m[0]! * m[4]! - m[1]! * m[3]!)) || 1
    const edge = (l.type === 'text' ? l.fontSize * 0.4 : 0) + (l.stroke?.width ?? 0) * 2 + l.blur * 3 + ht.size
    const [x0, y0, x1, y1] = [-w / 2 - edge, -h / 2 - edge, w / 2 + edge, h / 2 + edge]
    const k = Math.min(k0, 4096 / Math.max(x1 - x0, y1 - y0)), W = Math.ceil((x1 - x0) * k), H = Math.ceil((y1 - y0) * k)
    if (!(W > 0 && H > 0)) return
    const was = this.density
    this.density = k
    const sheet = s.keep(surface.makeSurface({ ...surface.imageInfo(), width: W, height: H, alphaType: ck.AlphaType.Premul })), c = sheet.getCanvas()
    c.clear(ck.TRANSPARENT)
    c.scale(k, k)
    c.translate(-x0, -y0)
    this.drawLayer(s, surface, c, flat, assets, contents)
    sheet.flush()
    this.density = was
    const image = s.keep(sheet.makeImageSnapshot())
    const picture = s.keep(image.makeShaderOptions(ck.TileMode.Decal, ck.TileMode.Decal, ck.FilterMode.Linear, ck.MipmapMode.None,
      ck.Matrix.multiply(ck.Matrix.translated(x0, y0), ck.Matrix.scaled(1 / k, 1 / k))))
    const p = s.keep(new ck.Paint())
    p.setAntiAlias(true)
    p.setAlphaf(l.opacity)
    p.setBlendMode(this.blend(l))
    p.setShader(s.keep(this.halftone.makeShaderWithChildren(halftoneUniforms(w, h, ht.size, ht.angle, ht.fade, 1 / k0, ht.shape === 'square'), [picture])))
    canvas.drawRect(ck.LTRBRect(x0, y0, x1, y1), p)
  }
  private blend({ blend }: Layer) {
    const { BlendMode: B } = this.ck
    return { normal: B.SrcOver, multiply: B.Multiply, screen: B.Screen, overlay: B.Overlay, plus: B.Plus }[blend]
  }

  private drawLayer(s: Scope, surface: Surface, canvas: Canvas, l: Layer, assets: Assets, contents: (c: Canvas) => void) {
    if (l.opacity <= 0.001 || l.scale <= 0) return
    const ck = this.ck
    const [w, h] = l.size
    const place = matrix(l), leans = tilted(l)
    // Edge on, there is nothing to see.
    if (leans && !inverse(place).every(Number.isFinite) || Math.abs(Math.cos(l.rotateX * Math.PI / 180) * Math.cos(l.rotateY * Math.PI / 180)) < 0.002) return
    canvas.save()
    // Scale, turn and tilt about the anchor.
    canvas.concat(place)
    if (l.halftone) { this.drawHalftone(s, surface, canvas, l, assets, contents); canvas.restore(); return }

    const glass = l.backgroundBlur > 0.05 && (l.type === 'rectangle' || l.type === 'ellipse' || (l.type === 'frame' && !l.mask))
    if (glass) {
      const box = ck.XYWHRect(-w / 2, -h / 2, w, h), r = Math.min(l.cornerRadius, w / 2, h / 2)
      canvas.save()
      canvas.clipRRect(l.type === 'ellipse' ? ck.RRectXY(box, w / 2, h / 2) : ck.RRectXY(box, r, r), ck.ClipOp.Intersect, true)
      // The glass is tilted; what is seen through it is not.
      if (leans) canvas.concat(inverse(place))
      // A faded layer blurs less. A gradient that fades out takes the blur with it, measured against its strongest color: in steps, each a
      // blur of what the last one left, so it really gets sharper and is not just a sharp picture over a soft one.
      const alphas = typeof l.fill === 'string' ? [1] : l.fill.colors.map(c => rgba(c)[3] / 255), most = Math.max(...alphas)
      const steps = most > 0 && Math.min(...alphas) < most - 0.01 ? 8 : 1
      for (let i = 0; i < steps; i++) {
        // Blurs add up as squares, so these make a radius that grows evenly from nothing: equal ones would start with a jump.
        const size = (leans ? l.scale : 1) * l.backgroundBlur * l.opacity * Math.sqrt(2 * i + 1) / steps
        canvas.saveLayer(undefined, null, s.keep(ck.ImageFilter.MakeBlur(size, size, ck.TileMode.Mirror, null)), undefined, ck.TileMode.Mirror)
        if (steps > 1) {
          const fade = this.paint(s, l.fill, w, h, -w / 2, -h / 2)
          fade.setColorFilter(s.keep(ck.ColorFilter.MakeMatrix([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, steps / most, -i])))
          fade.setBlendMode(ck.BlendMode.DstIn)
          if (leans) canvas.concat(place)
          // Everywhere, not just the box: at a box's soft edge some of the blur would be left, as a hairline.
          canvas.drawPaint(fade)
        }
        canvas.restore()
      }
      canvas.restore()
    }

    if (leans && this.soft.has(l.id) && (l.blur > 0.05 || l.shadow || l.type === 'frame' || l.type === 'text')) {
      this.drawTilted(s, surface, canvas, l, assets, contents)
      canvas.restore()
      return
    }

    // Opacity, blend, blur and shadow act on the finished layer as one picture.
    const group = l.opacity < 0.999 || l.blend !== 'normal' || l.blur > 0.05 || l.shadow
    if (group) {
      const p = s.keep(new ck.Paint())
      p.setAlphaf(l.opacity)
      p.setBlendMode(this.blend(l))
      let f = l.blur > 0.05 ? s.keep(ck.ImageFilter.MakeBlur(l.blur, l.blur, ck.TileMode.Decal, null)) : null
      if (l.shadow) f = s.keep(ck.ImageFilter.MakeDropShadow(l.shadow.x, l.shadow.y, l.shadow.blur / 2, l.shadow.blur / 2, this.color(l.shadow.color), f))
      if (f) p.setImageFilter(f)
      canvas.saveLayer(p)
    }

    const rect = ck.XYWHRect(-w / 2, -h / 2, w, h)
    const r = Math.min(l.cornerRadius, w / 2, h / 2)
    const shape = ck.RRectXY(rect, r, r)
    // Trimmed, a shape is only the part of its outline that is drawn: no fill.
    const trimmed = (l.type === 'ellipse' || l.type === 'rectangle' || l.type === 'path') && (l.drawFrom > 0.0001 || l.drawTo < 0.9999 || l.drawTo - l.drawFrom < 0.9999)
    switch (l.type) {
      case 'text': this.drawText(s, canvas, l); break
      case 'ellipse': if (!trimmed) canvas.drawOval(rect, this.paint(s, l.fill, w, h, -w / 2, -h / 2)); break
      case 'rectangle': if (!trimmed) canvas.drawRRect(shape, this.paint(s, l.fill, w, h, -w / 2, -h / 2)); break
      case 'path': { const d = this.shapePath(s, l); if (d && !trimmed) canvas.drawPath(d, this.paint(s, l.fill, w, h, -w / 2, -h / 2)); break }
      case 'frame': {
        if (!l.mask) canvas.drawRRect(shape, this.paint(s, l.fill, w, h, -w / 2, -h / 2))
        if (l.mask) canvas.saveLayer()
        canvas.save()
        if (l.clip) canvas.clipRRect(shape, ck.ClipOp.Intersect, true)
        canvas.translate(-w / 2, -h / 2)
        contents(canvas)
        canvas.restore()
        if (l.mask) {
          // The contents show only as far as the fill is opaque.
          const p = s.keep(new ck.Paint())
          p.setBlendMode(ck.BlendMode.DstIn)
          canvas.saveLayer(p)
          canvas.drawRRect(shape, this.paint(s, l.fill, w, h, -w / 2, -h / 2))
          canvas.restore()
          canvas.restore()
        }
        break
      }
      case 'image': case 'video': {
        const src = l.type === 'video' ? assets.frame(l) : undefined
        const img = src ? surface.makeImageFromTextureSource(src as unknown as TexImageSource as HTMLVideoElement, undefined, true) : l.type === 'image' ? assets.image(l) : undefined
        if (src && img) s.keep(img)
        canvas.save()
        canvas.clipRRect(shape, ck.ClipOp.Intersect, true)
        if (img) {
          const [cx, cy, cw, ch] = l.crop, W = img.width(), H = img.height()
          const iw = W * cw, ih = H * ch
          const k = l.sizing === 'fit' ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih)
          const p = s.keep(new ck.Paint())
          const dest = ck.XYWHRect(-iw * k / 2, -ih * k / 2, iw * k, ih * k), mips = src ? ck.MipmapMode.None : ck.MipmapMode.Linear
          if (l.slice && l.type === 'image') {
            // One mesh, so there are no seams between the pieces when it is turned or scaled.
            const pieces = sliced(l.slice, [W * cx, H * cy, iw, ih], [w, h], l.mediaSize[0] ? l.mediaSize[0] / W : 1)
            const corners = ([x, y, w, h]: number[], dx = 0, dy = 0) => [x! + dx, y! + dy, x! + w! + dx, y! + dy, x! + w! + dx, y! + h! + dy, x! + dx, y! + dy, x! + w! + dx, y! + h! + dy, x! + dx, y! + h! + dy]
            const mesh = s.keep(ck.MakeVertices(ck.VertexMode.Triangles, pieces.flatMap(q => corners(q.to, -w / 2, -h / 2)), pieces.flatMap(q => corners(q.from))))
            const shader = s.keep(img.makeShaderOptions(ck.TileMode.Clamp, ck.TileMode.Clamp, ck.FilterMode.Linear, mips))
            p.setShader(recoloured(l) ? s.keep(this.recolour.makeShaderWithChildren(colorUniforms(l), [shader])) : shader)
            canvas.drawVertices(mesh, ck.BlendMode.Dst, p)
          } else if (recoloured(l)) {
            const m = ck.Matrix.multiply(ck.Matrix.translated(-iw * k / 2 - W * cx * k, -ih * k / 2 - H * cy * k), ck.Matrix.scaled(k, k))
            const shader = s.keep(img.makeShaderOptions(ck.TileMode.Clamp, ck.TileMode.Clamp, ck.FilterMode.Linear, mips, m))
            p.setShader(s.keep(this.recolour.makeShaderWithChildren(colorUniforms(l), [shader])))
            canvas.drawRect(dest, p)
          } else canvas.drawImageRectOptions(img, ck.XYWHRect(W * cx, H * cy, iw, ih), dest, ck.FilterMode.Linear, mips, p)
        } else canvas.drawRect(rect, this.paint(s, '#8886', w, h, 0, 0))
        canvas.restore()
      }
    }
    if (l.stroke && l.stroke.width > 0 && l.type !== 'text') {
      const p = this.paint(s, l.stroke.color, w, h, -w / 2, -h / 2)
      p.setStyle(ck.PaintStyle.Stroke)
      p.setStrokeWidth(l.stroke.width)
      p.setStrokeCap({ butt: ck.StrokeCap.Butt, round: ck.StrokeCap.Round, square: ck.StrokeCap.Square }[l.stroke.cap ?? 'butt'])
      p.setStrokeJoin(l.stroke.cap === 'round' ? ck.StrokeJoin.Round : ck.StrokeJoin.Miter)
      // Inside the box, so the stroke never reaches past what the frame says. A path's line is its own.
      const i = l.type === 'path' ? 0 : l.stroke.width / 2
      const inset = ck.XYWHRect(-w / 2 + i, -h / 2 + i, Math.max(w - 2 * i, 0), Math.max(h - 2 * i, 0))
      const dash = l.type !== 'frame' && l.stroke.dash
      if (trimmed || dash) {
        const whole = l.type === 'path' ? this.shapePath(s, l) : l.type === 'ellipse' ? this.ellipsePath(s, inset) : this.built(s, b => b.addRRect(ck.RRectXY(inset, Math.max(r - i, 0), Math.max(r - i, 0))))
        if (whole) {
          const it = s.keep(new ck.ContourMeasureIter(whole, false, 1))
          let length = 0, closed = true
          for (let m = it.next(); m; m = it.next()) { s.keep(m); length += m.length(); closed &&= m.isClosed() }
          for (const [a, b] of pieces(l.drawFrom, l.drawTo, dash || null, length, closed)) {
            // An ellipse's pieces are arcs, made as such, so one that passes twelve o'clock has no seam there.
            const part = l.type === 'ellipse' ? this.built(s, x => { x.addArc(inset, -90 + a * 360, (b - a) * 360) }) : this.trim(s, whole, a, b)
            if (part) canvas.drawPath(part, p)
          }
        }
      } else if (l.type === 'path') { const d = this.shapePath(s, l); if (d) canvas.drawPath(d, p) }
      else if (l.type === 'ellipse') canvas.drawOval(inset, p)
      else canvas.drawRRect(ck.RRectXY(inset, Math.max(r - i, 0), Math.max(r - i, 0)), p)
    }
    if (group) canvas.restore()
    canvas.restore()
  }


  // MARK: paths

  /** Round an ellipse from twelve o'clock, clockwise, so fractions of it are where a clock face says. */
  private ellipsePath(s: Scope, box: Float32Array): Path {
    return this.built(s, b => { b.addArc(box, -90, 180); b.arcToOval(box, 90, 180, false); b.close() })
  }
  private built(s: Scope, make: (b: PathBuilder) => void, from?: Path): Path {
    const b = from ? new this.ck.PathBuilder(from) : new this.ck.PathBuilder()
    make(b)
    return s.keep(b.detachAndDelete())
  }

  /** A layer's own path, or the one its words follow, stretched to its box (centred on the middle, as layers are drawn). */
  private shapePath(s: Scope, l: Layer): Path | null {
    const ck = this.ck, [w, h] = l.size
    if (!l.path) return null
    if (l.path === 'circle') return this.ellipsePath(s, ck.XYWHRect(-w / 2, -h / 2, w, h))
    const raw = ck.Path.MakeFromSVGString(l.path)
    if (!raw) return null
    s.keep(raw)
    const [x0, y0, x1, y1] = raw.computeTightBounds(), bw = x1! - x0!, bh = y1! - y0!
    // A straight line has no height to stretch: it keeps its own, in the middle.
    const kx = bw > 1e-6 ? w / bw : 1, ky = bh > 1e-6 ? h / bh : 1
    const m = ck.Matrix.multiply(ck.Matrix.translated(-w / 2 + (bw > 1e-6 ? 0 : w / 2 - bw / 2), -h / 2 + (bh > 1e-6 ? 0 : h / 2 - bh / 2)), ck.Matrix.scaled(kx, ky), ck.Matrix.translated(-x0!, -y0!))
    return this.built(s, b => { b.transform(m) }, raw)
  }

  /** The stretch of a path from one fraction of its length to another; past 1 it goes on round from the start, if it is closed. */
  private trim(s: Scope, path: Path, from: number, to: number): Path | null {
    const ck = this.ck, it = s.keep(new ck.ContourMeasureIter(path, false, 1)), parts: { m: ReturnType<typeof it.next> & {}; start: number }[] = []
    let total = 0, closed = true
    for (let m = it.next(); m; m = it.next()) { s.keep(m); parts.push({ m, start: total }); total += m.length(); closed &&= m.isClosed() }
    if (!total || to <= from) return null
    const out = new ck.PathBuilder()
    const span = (a: number, b: number) => { for (const { m, start } of parts) {
      const lo = Math.max(a - start, 0), hi = Math.min(b - start, m.length())
      if (hi > lo) out.addPath(s.keep(m.getSegment(lo, hi, true)))
    } }
    if (to - from >= 1 && closed) { out.delete(); return path }
    let a = from * total, b = to * total
    if (closed) { const k = Math.floor(a / total) * total; a -= k; b -= k }
    if (b > total && closed) { span(a, total); span(0, b - total) } else span(Math.max(a, 0), Math.min(b, total))
    return s.keep(out.detachAndDelete())
  }

  /** Words along a path: each letter is the line of words seen through that letter's slot, turned to lie on the path. */
  private drawTextOnPath(s: Scope, canvas: Canvas, l: Layer, outline: Paint | null) {
    const ck = this.ck, path = this.shapePath(s, l)
    if (!path) return
    const m = s.keep(new ck.ContourMeasureIter(path, false, 1)).next()
    if (!m) return
    s.keep(m)
    const L = m.length(), closed = m.isClosed() || l.path === 'circle'
    const line: Layer = { ...l, text: l.text.replace(/\s*\n\s*/g, ' '), size: [100_000, 1], align: 'left' }
    let p = s.keep(this.paragraph(line))
    const width = p.getLongestLine() - l.letterSpacing / 100 * l.fontSize, baseline = p.getLineMetrics()[0]?.baseline ?? l.fontSize
    // A gradient goes over the words, not the room they were measured in.
    if (l.textFill) { line.size = [width + 1, 1]; p = s.keep(this.paragraph(line)) }
    const under = outline && s.keep(this.paragraph(line, outline))
    // The letters straddle the path: the middle of a capital is on it.
    const drop = l.fontSize * 0.35
    const begin = l.pathOffset * L - (l.align === 'center' ? width / 2 : l.align === 'right' ? width : 0)
    const glyphs = [...line.text.matchAll(/\S/gu)].map(g => {
      const r = p.getRectsForRange(g.index, g.index + g[0].length, ck.RectHeightStyle.Max, ck.RectWidthStyle.Tight)[0]?.rect
      return r ? { x0: r[0]!, x1: r[2]! } : null
    }).filter(g => g !== null)
    const n = glyphs.length, window = n > 1 ? 1 / n + (1 - 1 / n) * 0.55 : 1, stagger = n > 1 ? (1 - window) / (n - 1) : 0
    const reveal = l.revealStyle && l.reveal < 1, pad = l.fontSize * 0.2 + (l.stroke?.width ?? 0)
    glyphs.forEach((g, i) => {
      let raw = 1
      if (reveal) { raw = Math.min(Math.max((l.reveal - i * stagger) / window, 0), 1); if (raw <= 0) return }
      const e = 1 - (1 - raw) ** 3, mid = (g.x0 + g.x1) / 2
      let d = begin + mid
      if (closed) d = ((d % L) + L) % L
      else if (d < 0 || d > L) return
      const [px, py, tx, ty] = m.getPosTan(l.pathReverse ? L - d : d)
      const turn = Math.atan2(l.pathReverse ? -ty! : ty!, l.pathReverse ? -tx! : tx!) * 180 / Math.PI
      canvas.save()
      canvas.translate(px!, py!)
      canvas.rotate(turn, 0, 0)
      if (reveal && l.revealStyle === 'rise') canvas.translate(0, (1 - e) * l.fontSize * 0.6)
      if (reveal && l.revealStyle === 'pop') canvas.scale(0.5 + e * 0.5, 0.5 + e * 0.5)
      if (reveal && l.revealStyle !== 'typewriter') {
        const a = s.keep(new ck.Paint())
        a.setAlphaf(e)
        if (l.revealStyle === 'blur' && e < 0.99) a.setImageFilter(s.keep(ck.ImageFilter.MakeBlur((1 - e) * l.fontSize * 0.3, (1 - e) * l.fontSize * 0.3, ck.TileMode.Decal, null)))
        canvas.saveLayer(a)
      }
      // Its slot reaches half way to each neighbour, so nothing of them shows and nothing of it is cut.
      const left = i ? (glyphs[i - 1]!.x1 + g.x0) / 2 : g.x0 - pad, right = i < n - 1 ? (g.x1 + glyphs[i + 1]!.x0) / 2 : g.x1 + pad
      canvas.clipRect(ck.LTRBRect(left - mid, -l.fontSize * 2, right - mid, l.fontSize * 2), ck.ClipOp.Intersect, true)
      canvas.translate(-mid, drop - baseline)
      this.letters(s, canvas, line, p, under, 0, 0)
      if (reveal && l.revealStyle !== 'typewriter') canvas.restore()
      canvas.restore()
    })
  }

  // MARK: text

  /** The words, over their outline. The outline is cut away wherever the letters are, so it is only round them: see-through
   *  letters are hollow, and a font whose letters are made of overlapping shapes shows no lines where they cross. */
  private letters(s: Scope, canvas: Canvas, l: Layer, p: Paragraph, under: Paragraph | null, x: number, y: number) {
    // At their own origin, so a gradient on the letters lies over the words, wherever they are drawn.
    canvas.save()
    canvas.translate(x, y)
    x = y = 0
    if (under) {
      const ck = this.ck, cut = s.keep(new ck.Paint())
      cut.setBlendMode(ck.BlendMode.DstOut)
      canvas.saveLayer()
      canvas.drawParagraph(under, x, y)
      canvas.saveLayer(cut)
      canvas.drawParagraph(this.solid(s, l, p), x, y)
      canvas.restore()
      canvas.restore()
    }
    canvas.drawParagraph(p, x, y)
    canvas.restore()
  }
  /** The same words in one opaque colour, laid out as they are. */
  private solid(s: Scope, l: Layer, as: Paragraph): Paragraph {
    let q = this.solids.get(as)
    if (!q) { q = s.keep(this.paragraph({ ...l, text: this.texts.get(as) ?? l.text, textColor: '#000000', textFill: null, size: [this.widths.get(as) ?? l.size[0], l.size[1]] })); this.solids.set(as, q) }
    return q
  }
  private solids = new WeakMap<Paragraph, Paragraph>()
  private texts = new WeakMap<Paragraph, string>()
  private widths = new WeakMap<Paragraph, number>()

  /** Skia spaces letters out after each one, the last too, so centred or right-aligned words would sit off by that much
   *  (or half of it): this is how far to move them back. */
  private trailing(l: Layer) {
    const after = l.letterSpacing / 100 * l.fontSize
    return l.align === 'center' ? after / 2 : l.align === 'right' ? after : 0
  }

  /** `outline`: a paint to draw the letters with instead of their colour. */
  private paragraph(l: Layer, outline?: Paint): Paragraph {
    const ck = this.ck, W = ck.FontWeight
    const weights = [W.Thin, W.ExtraLight, W.Light, W.Normal, W.Medium, W.SemiBold, W.Bold, W.ExtraBold, W.Black]
    const textStyle = {
      color: this.color(l.textColor), fontFamilies: [l.font, 'Inter'], fontSize: l.fontSize,
      fontStyle: { weight: weights[Math.round(l.weight / 100) - 1]! },
      heightMultiplier: l.lineHeight, halfLeading: true,
      letterSpacing: l.letterSpacing / 100 * l.fontSize,
      ...(l.tabular ? { fontFeatures: [{ name: 'tnum', value: 1 }] } : {}),
    }
    const style = new ck.ParagraphStyle({ textAlign: { left: ck.TextAlign.Left, center: ck.TextAlign.Center, right: ck.TextAlign.Right }[l.align], textStyle })
    const b = ck.ParagraphBuilder.MakeFromFontProvider(style, this.fonts)
    if (!outline && l.textFill) {
      // Over the words as they are laid out in the box: its width, and as tall as they come.
      const lines = Math.max(l.text.split('\n').length, 1), tall = Math.max(l.fontSize * l.lineHeight * lines, l.fontSize)
      const scope = new Scope(), paint = this.paint(scope, l.textFill, l.size[0], tall, 0, 0), clear = new ck.Paint()
      clear.setColor(ck.TRANSPARENT)
      b.pushPaintStyle(new ck.TextStyle(textStyle), paint, clear)
      clear.delete()
      // The style keeps its own copy of the paint, as the outline's does.
      scope.free()
    }
    if (outline) {
      const clear = new ck.Paint()
      clear.setColor(ck.TRANSPARENT)
      b.pushPaintStyle(new ck.TextStyle(textStyle), outline, clear)
      clear.delete()
    }
    b.addText(l.text)
    const p = b.build()
    p.layout(l.size[0])
    b.delete()
    this.texts.set(p, l.text)
    this.widths.set(p, l.size[0])
    return p
  }

  private sizes = new Map<string, { width: number; height: number }>()
  /** Asked for on every frame, about words that mostly stay the same. */
  readonly textSize = (l: Layer, width: number | null) => {
    const key = JSON.stringify([l.text, l.font, l.weight, l.fontSize, l.lineHeight, l.letterSpacing, l.tabular, width])
    let m = this.sizes.get(key)
    if (!m) {
      const p = this.paragraph({ ...l, size: [width ?? 100_000, 1] })
      m = { width: p.getLongestLine(), height: p.getHeight() }
      p.delete()
      if (this.sizes.size > 2000) this.sizes.clear()
      this.sizes.set(key, m)
    }
    return m
  }

  /** How big the words come out, for telling an agent when they do not fit their box. */
  measure(l: Layer): { width: number; height: number } {
    const p = this.paragraph(l)
    const m = { width: p.getLongestLine(), height: p.getHeight() }
    p.delete()
    return m
  }

  private drawText(s: Scope, canvas: Canvas, l: Layer) {
    const ck = this.ck
    const p = s.keep(this.paragraph(l))
    // Twice as wide and behind the letters, so the border is all outside them and they stay as thick as they were.
    const border = l.stroke?.width ?? 0, outline = border > 0 ? this.paint(s, l.stroke!.color, 1, 1, 0, 0) : null
    if (outline) { outline.setStyle(ck.PaintStyle.Stroke); outline.setStrokeWidth(border * 2); outline.setStrokeJoin(ck.StrokeJoin.Round) }
    if (l.path) return this.drawTextOnPath(s, canvas, l, outline)
    if (Math.abs(l.bend) > 0.05) {
      // Round a circle just big enough for the words to take that share of it: bowed up, they are on the top of it;
      // bowed down, on the bottom, read the other way round.
      const line = this.measure({ ...l, text: l.text.replace(/\s*\n\s*/g, ' '), size: [100_000, 1] }).width
      const turn = Math.abs(l.bend) / 100 * 2 * Math.PI, r = Math.max(line / turn, 1), up = l.bend > 0
      // How far the arc falls from its middle to its ends: it is centred on that, so it stays in its box as it bends.
      const fall = r * (1 - Math.cos(Math.min(turn / 2, Math.PI)))
      canvas.save()
      canvas.translate(0, up ? r - fall / 2 : fall / 2 - r)
      this.drawTextOnPath(s, canvas, { ...l, path: 'circle', size: [2 * r, 2 * r], pathReverse: !up, pathOffset: up ? 0 : 0.5, align: 'center' }, outline)
      canvas.restore()
      return
    }
    const x = -l.size[0] / 2 + this.trailing(l), y = -p.getHeight() / 2
    if (!l.revealStyle || l.reveal >= 1) {
      this.letters(s, canvas, l, p, outline && s.keep(this.paragraph(l, outline)), x, y)
      return
    }
    if (l.reveal <= 0) return

    // Each unit is its own LINE seen through the unit's box. The whole paragraph would show the tails of
    // the line above wherever lines sit close.
    const alone = p.getLineMetrics().map(m => {
      const line = { ...l, text: l.text.slice(m.startIndex, m.endExcludingWhitespaces) }, q = s.keep(this.paragraph(line))
      return { p: q, under: outline && s.keep(this.paragraph(line, outline)), y: m.baseline - (q.getLineMetrics()[0]?.baseline ?? m.baseline) }
    })
    const units = this.units(p, l)
    const n = units.length
    const window = n > 1 ? 1 / n + (1 - 1 / n) * 0.55 : 1
    const stagger = n > 1 ? (1 - window) / (n - 1) : 0
    units.forEach((u, i) => {
      const raw = Math.min(Math.max((l.reveal - i * stagger) / window, 0), 1)
      if (raw <= 0) return
      const e = 1 - (1 - raw) ** 3
      const pad = l.fontSize * 0.3 + border
      canvas.save()
      const cx = x + (u[0] + u[2]) / 2, cy = y + (u[1] + u[3]) / 2
      if (l.revealStyle === 'rise') canvas.translate(0, (1 - e) * l.fontSize * 0.6)
      if (l.revealStyle === 'pop') { canvas.translate(cx, cy); canvas.scale(0.5 + e * 0.5, 0.5 + e * 0.5); canvas.translate(-cx, -cy) }
      if (l.revealStyle !== 'typewriter') {
        const a = s.keep(new ck.Paint())
        a.setAlphaf(e)
        if (l.revealStyle === 'blur' && e < 0.99) a.setImageFilter(s.keep(ck.ImageFilter.MakeBlur((1 - e) * l.fontSize * 0.3, (1 - e) * l.fontSize * 0.3, ck.TileMode.Decal, null)))
        canvas.saveLayer(a)
      }
      canvas.clipRect(ck.LTRBRect(x + u[0], y + u[1] - pad, x + u[2], y + u[3] + pad), ck.ClipOp.Intersect, true)
      const line = alone[u[4]]!
      this.letters(s, canvas, l, line.p, line.under, x, y + line.y)
      if (l.revealStyle !== 'typewriter') canvas.restore()
      canvas.restore()
    })
  }

  /** Left, top, right, bottom, and which line. */
  private units(p: Paragraph, l: Layer): [number, number, number, number, number][] {
    const ck = this.ck
    // Lines as laid out: each box meets the next, where a font's own height would overlap it.
    let y = 0
    const lines = p.getLineMetrics().map(m => ({ top: y, bottom: (y += m.height) }))
    const border = l.stroke?.width ?? 0
    if (l.revealUnit === 'line') return lines.map((n, i) => [-border, n.top, l.size[0] + border, n.bottom, i])
    const rects = (a: number, b: number) => p.getRectsForRange(a, b, ck.RectHeightStyle.Tight, ck.RectWidthStyle.Tight).map(({ rect: [x0, y0, x1, y1] }) => {
      const mid = (y0! + y1!) / 2, found = lines.findIndex(n => mid < n.bottom), i = found < 0 ? lines.length - 1 : found
      return [x0!, lines[i]!.top, x1!, lines[i]!.bottom, i] as const
    })
    const pattern = l.revealUnit === 'word' ? /\S+/g : /\S/gu
    return [...l.text.matchAll(pattern)].flatMap(m => {
      // Words get a little room at the sides for overhang; letters would show their neighbours.
      const word = l.revealUnit === 'word', pad = word ? l.fontSize * 0.06 : 0, open = (c: string | undefined) => pad + (word || !c?.trim() ? border : 0)
      const before = open(l.text[m.index - 1]), after = open(l.text[m.index + m[0].length])
      return rects(m.index, m.index + m[0].length).map(([a, b, c, d, i]): [number, number, number, number, number] => [a - before, b, c + after, d, i])
    })
  }

  // MARK: paint

  private color(hex: string) { const [r, g, b, a] = rgba(hex); return this.ck.Color(r, g, b, a / 255) }

  private paint(s: Scope, fill: Fill, w: number, h: number, x: number, y: number): Paint {
    const ck = this.ck
    const p = s.keep(new ck.Paint())
    p.setAntiAlias(true)
    if (typeof fill === 'string') { p.setColor(this.color(fill)); return p }
    const colors = fill.colors.map(c => this.color(c))
    const stops = fill.stops ?? colors.map((_, i) => i / (colors.length - 1))
    const cx = x + w / 2, cy = y + h / 2
    if (fill.kind === 'sweep') {
      // Skia sweeps from three o'clock; this one starts at twelve, turned on by its angle.
      const m = ck.Matrix.rotated(((fill.angle ?? 0) - 90) * Math.PI / 180, cx, cy)
      p.setShader(s.keep(ck.Shader.MakeSweepGradient(cx, cy, colors, stops, ck.TileMode.Clamp, m)))
    } else if (fill.kind === 'radial') {
      // Elliptical, so a soft glow reaches nothing exactly at the edge of its box.
      const m = ck.Matrix.multiply(ck.Matrix.translated(cx, cy), ck.Matrix.scaled(1, h / w))
      p.setShader(s.keep(ck.Shader.MakeRadialGradient([0, 0], w / 2, colors, stops, ck.TileMode.Clamp, m)))
    } else {
      const a = (fill.angle ?? 90) * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a)
      const reach = (Math.abs(dx) * w + Math.abs(dy) * h) / 2
      p.setShader(s.keep(ck.Shader.MakeLinearGradient([cx - dx * reach, cy - dy * reach], [cx + dx * reach, cy + dy * reach], colors, stops, ck.TileMode.Clamp)))
    }
    return p
  }
}
