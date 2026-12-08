import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyEdits } from '../src/core/edits.ts'
import { handlePoint, hits, resize, snap, toBoard, toLocal, type Handle } from '../src/core/geometry.ts'
import { newDoc } from '../src/core/model.ts'

const near = (a: number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]!) < 1e-6, `${a} is not ${b}`))
const box = { center: [500, 400] as [number, number], size: [200, 100] as [number, number], anchor: [0.2, 0.9] as [number, number], rotation: 30, scale: 1.5 }

test('board and layer coordinates undo each other', () => {
  near(toLocal(box, toBoard(box, [37, -12])), [37, -12])
  assert.ok(hits(box, toBoard(box, [99, 49])))
  assert.ok(!hits(box, toBoard(box, [101, 0])))
})

test('a resize leaves the opposite side where it is, however the layer is turned', () => {
  for (const h of [[1, 1], [-1, -1], [1, 0], [0, -1]] as Handle[]) {
    const o: Handle = [-h[0] as any, -h[1] as any]
    const r = { ...box, ...resize(box, h, toBoard(box, [h[0] * 160, h[1] * 90]), false, false) }
    near(handlePoint(r, o), handlePoint(box, o))
    if (h[0]) assert.ok(Math.abs(r.size[0] - 260) < 1e-6)
    else assert.equal(r.size[0], 200)
  }
})

test('resizing from the middle and in proportion', () => {
  const r = { ...box, ...resize(box, [1, 1], toBoard(box, [200, 100]), true, true) }
  near(r.size, [400, 200])
  // Pulled in along a thin strip, it shrinks, though the hand slips down a little.
  const strip: any = { ...box, size: [700, 100] }
  assert.ok(resize(strip, [1, 1], toBoard(strip, [200, 70]), true, false).size[0] < 600)
  near(toBoard(r, [0, 0]), toBoard(box, [0, 0]))
})

test('a layer cannot be turned inside out', () => {
  const r = resize(box, [1, 1], toBoard(box, [-900, -900]), false, false)
  near(r.size, [4, 4])
})

test('snapping takes the nearest line in reach', () => {
  assert.deepEqual(snap([10, 50], [0, 53, 100], 6), { by: 3, at: 53 })
  assert.deepEqual(snap([10], [30], 6), { by: 0, at: null })
})

const start = () => applyEdits(newDoc('t'), [
  { op: 'add', type: 'rectangle', props: { name: 'r', start: 1, end: 2 } },
  { op: 'animate', layer: 'r', at: 1, duration: 1, from: { opacity: 0 }, to: { opacity: 1 } }]).doc
const run = (...e: any[]) => { const r = applyEdits(start(), e); return { ...r, ls: r.doc.boards[0]!.layers, l: r.doc.boards[0]!.layers[0]! } }

test('shifting a layer carries its keys and stops at zero', () => {
  const { l } = run({ op: 'shift', layer: 'r', by: -5 })
  assert.deepEqual([l.start, l.end, ...l.keys.map(k => k.time)], [0, 1, 0, 1])
})

test('keys move, merge, ease and go', () => {
  assert.deepEqual(run({ op: 'moveKey', layer: 'r', time: 2, to: 1.5 }).l.keys.map(k => k.time), [1, 1.5])
  const merged = run({ op: 'moveKey', layer: 'r', time: 1, to: 2 }).l.keys
  assert.deepEqual([merged.length, merged[0]!.values.opacity], [1, 0])
  assert.equal(run({ op: 'easeKey', layer: 'r', time: 2, in: 'bounce' }).l.keys[1]!.in, 'bounce')
  assert.equal(run({ op: 'deleteKey', layer: 'r', time: 1, prop: 'opacity' }).l.keys.length, 1)
  assert.ok(!run({ op: 'deleteKey', layer: 'r', time: 4 }).outcomes[0]!.ok)
})

test('a duplicate is its own layer, above the original', () => {
  const { ls } = run({ op: 'duplicate', layer: 'r' })
  assert.equal(ls.length, 2)
  assert.notEqual(ls[0]!.id, ls[1]!.id)
  ls[1]!.keys[0]!.values.opacity = 0.7
  assert.equal(ls[0]!.keys[0]!.values.opacity, 0)
})

import { resizeCrop, slideCrop, uncropped, visibleCrop } from '../src/core/geometry.ts'
import { resolve } from '../src/core/keyframes.ts'
import { layerEnd, newLayer, sourceTime } from '../src/core/model.ts'

const clip = () => {
  const d = newDoc('t'), b = d.boards[0]!
  b.duration = 10
  b.layers.push({ ...newLayer('video', b), id: 'v', name: 'v', media: 'x', mediaDuration: 30, start: 1, end: 7, trimStart: 4, speed: 2,
    keys: [{ time: 2, values: { scale: 1 }, in: 'linear', out: 'linear' }, { time: 6, values: { scale: 3 }, in: 'linear', out: 'linear' }] })
  return d
}
const cut = (...e: any[]) => { const r = applyEdits(clip(), e); return { b: r.doc.boards[0]!, ls: r.doc.boards[0]!.layers, ok: r.outcomes[0]!.ok } }

test('a split shows exactly what was there, on both sides', () => {
  const was = clip().boards[0]!.layers[0]!, { ls: [a, z] } = cut({ op: 'split', layer: 'v', time: 4 })
  assert.deepEqual([a!.start, a!.end, z!.start, z!.end], [1, 4, 4, 7])
  for (const t of [1, 3, 3.9]) { near([sourceTime(a!, t), resolve(a!, t).scale], [sourceTime(was, t), resolve(was, t).scale]) }
  for (const t of [4, 5, 6.9]) { near([sourceTime(z!, t), resolve(z!, t).scale], [sourceTime(was, t), resolve(was, t).scale]) }
})

test('split past the last key: the second half simply is that pose', () => {
  const { ls: [, z] } = cut({ op: 'split', layer: 'v', time: 6.5 })
  assert.deepEqual([z!.keys.length, z!.scale], [0, 3])
})

test('a split outside the clip is refused', () => {
  for (const time of [0.5, 1, 7, 9]) assert.ok(!cut({ op: 'split', layer: 'v', time }).ok)
})

test('a freeze holds one frame and then carries on from it', () => {
  const { b, ls: [a, f, z] } = cut({ op: 'freeze', layer: 'v', time: 4, duration: 1.5 })
  assert.deepEqual([a!.end, f!.start, f!.end, z!.start, z!.end], [4, 4, 5.5, 5.5, 8.5])
  near([sourceTime(f!, 4), sourceTime(f!, 5.4), sourceTime(z!, 5.5)], [10, 10, 10])
  near([resolve(f!, 5).scale, resolve(z!, 5.5).scale], [2, 2])
  assert.equal(layerEnd(f!, b), 5.5)
})

const pic = (): any => ({ ...newLayer('image', newDoc('t').boards[0]!), ...box, mediaSize: [1000, 1000] })

test('filling a box cuts the sides off, and crop mode starts from what shows', () => {
  near(visibleCrop(pic()), [0, 0.25, 1, 0.5])
})

test('cropping moves the box and never the picture', () => {
  const l = pic(), c = visibleCrop(l), whole = uncropped({ ...l, crop: c })
  const r = resizeCrop(l, c, [1, 0], toBoard(l, [40, 0]))
  near(r.crop, [0, 0.25, 0.7, 0.5])
  const after = uncropped({ ...l, ...r })
  near(after.size, whole.size)
  near(toBoard({ ...l, ...after }, [0, 0]), toBoard({ ...l, ...whole }, [0, 0]))
  // Not past the picture's own edge.
  near(resizeCrop(l, c, [0, 1], toBoard(l, [0, 999])).crop, [0, 0.25, 1, 0.75])
  near(slideCrop(l, c, toBoard(l, [0, 0]), toBoard(l, [0, 50])), [0, 0, 1, 0.5])
})

test('a crop outside the picture is refused', () => {
  assert.ok(!cut({ op: 'set', layer: 'v', props: { crop: [0.5, 0, 0.8, 1] } }).ok)
  assert.ok(cut({ op: 'set', layer: 'v', props: { crop: [0.2, 0, 0.8, 1] } }).ok)
})
test('what is there from the beginning does not stop the rest moving earlier', () => {
  const made = applyEdits(newDoc('t', '9:16'), [{ op: 'add', type: 'frame', props: { name: 'f' } }, { op: 'add', type: 'rectangle', in: 'f', props: { name: 'r' } },
    { op: 'animate', layer: 'f', at: 2, duration: 1, from: { opacity: 0 }, to: { opacity: 1 } }]).doc
  const r = applyEdits(made, [{ op: 'shift', layer: 'f', by: -1 }])
  assert.ok(r.outcomes[0]!.ok, r.outcomes[0]!.message)
  assert.deepEqual(r.doc.boards[0]!.layers[0]!.keys.map(k => k.time), [1, 2])
  assert.deepEqual(r.doc.boards[0]!.layers.map(l => l.start), [0, 0])
  assert.match(applyEdits(made, [{ op: 'shift', layer: 'f', by: -5 }]).outcomes[0]!.message, /-2s, as far/)
  assert.equal(applyEdits(made, [{ op: 'shift', layer: 'r', by: -1 }]).outcomes[0]!.ok, false)
})
test('a clip moved to before 0 has been playing for longer', () => {
  const made = applyEdits(newDoc('t', '9:16'), [{ op: 'add', type: 'frame', props: { name: 'f', start: 2 } }, { op: 'import', in: 'f', props: { name: 'v', speed: 2 } }], [undefined, { file: '12345678-v.mp4', kind: 'video', width: 100, height: 100, duration: 9 }]).doc
  const l = applyEdits(made, [{ op: 'shift', layer: 'f', by: -1 }]).doc.boards[0]!.layers[1]!
  assert.deepEqual([l.start, l.trimStart], [0, 2])
})
test('files come in with the rest of a batch', () => {
  const pic = { file: '12345678-cat.png', kind: 'image' as const, width: 400, height: 200, duration: 0 }
  const r = applyEdits(newDoc('t', '9:16'), [{ op: 'import', path: '/x' }, { op: 'import', path: '/y' }, { op: 'set', layer: 'cat', props: { opacity: 0.5 } }, { op: 'import', path: '/z' }], [pic, 'No such file'])
  assert.deepEqual(r.outcomes.map(o => o.ok), [true, false, true, false])
  const l = r.doc.boards[0]!.layers[0]!
  assert.deepEqual([l.name, l.media, l.opacity, l.mediaSize], ['cat', pic.file, 0.5, [400, 200]])
})
test('a moment of a clip lands on a moment of the board', () => {
  const clip = { file: '12345678-v.mp4', kind: 'video' as const, width: 1000, height: 2000, duration: 20 }, put = (props: any) => applyEdits(newDoc('t', '9:16'), [{ op: 'import', props }], [clip])
  const l = put({ start: 2, speed: 2, sync: [10, 3] }).doc.boards[0]!.layers[0]!
  assert.ok(Math.abs(l.trimStart - 8) < 1e-9)
  assert.match(put({ start: 0, sync: [1, 3] }).outcomes[0]!.message, /start it at 2 s or later/)
  assert.equal(put({ sync: [99, 3] }).outcomes[0]!.ok, false)
  assert.deepEqual(put({ cropPixels: [100, 500, 500, 1000] }).doc.boards[0]!.layers[0]!.crop, [0.1, 0.25, 0.5, 0.5])
  assert.equal(put({ cropPixels: [900, 0, 500, 100] }).outcomes[0]!.ok, false)
})
test('a first key that changes what came before it says so', () => {
  const r = applyEdits(newDoc('t', '9:16'), [{ op: 'add', type: 'rectangle', props: { name: 'r' } }, { op: 'animate', layer: 'r', at: 2, duration: 1, from: { opacity: 0.3 }, to: { opacity: 1 } }, { op: 'add', type: 'rectangle', props: { name: 's', start: 1 } }, { op: 'animate', layer: 's', at: 1, duration: 1, from: { opacity: 0 }, to: { opacity: 1 } }])
  assert.match(r.outcomes[1]!.message, /opacity too/)
  assert.doesNotMatch(r.outcomes[3]!.message, /Note/)
  // Nor when the frame it is in has not begun.
  const f = applyEdits(newDoc('t', '9:16'), [{ op: 'add', type: 'frame', props: { name: 'f', start: 2 } }, { op: 'add', type: 'rectangle', in: 'f', props: { name: 'r' } }, { op: 'animate', layer: 'r', at: 2, duration: 1, from: { opacity: 0 }, to: { opacity: 1 } }])
  assert.doesNotMatch(f.outcomes[2]!.message, /Note/)
  assert.match(f.outcomes[2]!.message, /^2: animate [0-9a-f]{8} "r" opacity/)
})

test('a crop resizes in proportion and from the middle, and stays on the picture', () => {
  const l = pic(), c: any = [0.4, 0.45, 0.2, 0.1]
  for (const [keep, mid] of [[true, false], [false, true], [true, true]] as const) for (const h of [[1, 1], [-1, 0], [0, 1]] as Handle[]) for (const far of [130, 5000]) {
    const r = resizeCrop(l, c, h, toBoard(l, [h[0] * far, h[1] * far]), keep, mid)
    if (keep) near([r.size[0] / r.size[1]], [2])
    if (mid) near(toBoard({ ...l, ...r }, [0, 0]), toBoard(l, [0, 0]))
    near([r.crop[2] / r.size[0], r.crop[3] / r.size[1]], [c[2] / 200, c[3] / 100])
    for (const i of [0, 1]) assert.ok(r.crop[i]! >= -1e-9 && r.crop[i]! + r.crop[i + 2]! <= 1 + 1e-9, String(r.crop))
  }
})

test('a copy left behind stays put, underneath, and the first keeps its id', () => {
  const r = cut({ op: 'duplicate', layer: 'v', leave: true }, { op: 'set', layer: 'v', props: { center: [1, 2] } })
  assert.deepEqual([r.ls.length, r.ls[0]!.name, r.ls[1]!.id, r.ls[1]!.name], [2, 'v', 'v', 'v copy'])
  near(r.ls[0]!.center, clip().boards[0]!.layers[0]!.center)
  near(r.ls[1]!.center, [1, 2])
})
