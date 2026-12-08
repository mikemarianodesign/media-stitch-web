import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyEdits } from '../src/core/edits.ts'
import { scene, toFrame, toWorld } from '../src/core/frames.ts'
import { corners, handlePoint, hits, resize, toBoard, toLocal, uncropped, type Box, type Handle } from '../src/core/geometry.ts'
import { decode, newBoard, newDoc, newLayer } from '../src/core/model.ts'

const near = (a: number[], b: number[], by = 1e-6) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]!) < by, `${a} is not ${b}`))
const box: Box = { center: [500, 400], size: [400, 300], anchor: [0.5, 0.5], rotation: 0, scale: 1, rotateX: 0, rotateY: 40, perspective: 1000 }

test('what turns away is smaller, and what comes near is bigger', () => {
  const [tl, tr, br, bl] = corners(box) as any
  assert.ok(br[1] - tr[1] < 300 && bl[1] - tl[1] > 300)
  const tipped = corners({ ...box, rotateY: 0, rotateX: 40 }) as any
  assert.ok(tipped[1][0] - tipped[0][0] < 400 && tipped[2][0] - tipped[3][0] > 400)
  // As CSS has it: perspective(1000px) rotateY(40deg), 200 to the right.
  const a = 40 * Math.PI / 180
  near(toBoard(box, [200, 0]), [500 + 200 * Math.cos(a) / (1 + 200 * Math.sin(a) / 1000), 400])
})

test('a tilted layer is picked where it is drawn, and resized by its own plane', () => {
  const l: Box = { ...box, rotateX: 25, rotation: 20, scale: 1.4, anchor: [0.2, 0.8] }
  near(toLocal(l, toBoard(l, [37, -12])), [37, -12])
  assert.ok(hits(l, toBoard(l, [198, 148])) && !hits(l, toBoard(l, [202, 0])))
  for (const h of [[1, 1], [-1, 0]] as Handle[]) {
    const r = { ...l, ...resize(l, h, toBoard(l, [h[0] * 250, h[1] * 200]), false, false) }, o = [-h[0], -h[1]] as any
    near(handlePoint(r, o), handlePoint(l, o))
    near([r.size[0]], [450])
  }
})

test('edge on, nothing can be picked and nothing breaks', () => {
  const l = { ...box, rotateY: 90 }
  assert.ok(!hits(l, [500, 400]))
  assert.deepEqual(resize(l, [1, 1], [600, 600], false, false), { size: l.size, center: l.center })
})

test('however near the eye and however far it turns, no corner goes past the eye', () => {
  for (let r = 0; r <= 360; r += 15) for (const anchor of [[0, 0], [0.5, 1]] as any) {
    const c = corners({ ...box, anchor, size: [1080, 1920], rotateX: r, rotateY: r / 2, perspective: 100 })
    assert.ok(c.flat().every(v => Math.abs(v) < 60_000))
  }
})

test('what is in a tilted frame tilts with it', () => {
  const d = applyEdits(newDoc('x'), [
    { op: 'add', type: 'frame', props: { name: 'f', frame: [100, 200, 400, 600], rotateY: 35, rotateX: 10, rotation: 8, scale: 1.2 } },
    { op: 'add', type: 'frame', in: 'f', props: { name: 'g', frame: [50, 50, 200, 200], rotation: 20, rotateX: 30 } },
    { op: 'add', type: 'rectangle', in: 'g', props: { name: 'a', frame: [0, 0, 200, 200], rotateY: 0 } }], []).doc
  const b = d.boards[0]!, all = scene(b, 0, () => ({ width: 0, height: 0 })), get = (id: string) => all.get(id), of = (n: string) => all.get(b.layers.find(l => l.name === n)!.id)!
  const [f, g, a] = ['f', 'g', 'a'].map(of) as [any, any, any], w = toWorld(a, a.parent, get)
  // It covers the frame it is in, and each corner is where the frames take it, one after the other.
  corners(w).forEach((p, i) => near(p, corners(toWorld(g, g.parent, get))[i]!, 1e-3))
  const inF = toBoard(g, [30 - 100, 40 - 100]), want = toBoard(f, [inF[0] - 200, inF[1] - 300])
  near(toBoard(w, [30 - 100, 40 - 100]), want, 1e-3)
  near(toLocal(w, want), [-70, -60], 1e-3)
  // And back in its frame it is where it was.
  const back: any = toFrame(w, a.parent, get)
  near(back.center, a.center, 1e-3)
  assert.equal(back.outer, undefined)
})

test('a cropped picture that is tilted lies on the whole of it', () => {
  const l = { ...newLayer('image', newBoard()), ...box, mediaSize: [800, 600], crop: [0.25, 0.5, 0.5, 0.5], size: [400, 300], perspective: 3000, anchor: [0.1, 0.9] } as any
  const all = { ...l, ...uncropped(l) }
  near(toBoard(l, [-200, -150]), toBoard(all, [0.25 * 800 - 400, 0.5 * 600 - 300]))
  near(toBoard(l, [200, 150]), toBoard(all, [0.75 * 800 - 400, 300]))
})

test('tilt can be set and animated, and older files have none', () => {
  const d = applyEdits(newDoc('x'), [{ op: 'add', type: 'rectangle', props: { name: 'r', rotateX: 12, perspective: 900 } }, { op: 'animate', layer: 'r', at: 0, duration: 1, from: { rotateY: -90 }, to: { rotateY: 0 }, easing: 'linear' }], []).doc
  const l = d.boards[0]!.layers[0]!
  assert.deepEqual([l.rotateX, l.perspective, l.keys.map(k => k.values.rotateY)], [12, 900, [-90, 0]])
  const old = decode({ boards: [{ layers: [{ id: 'a', type: 'rectangle' }] }] }).boards[0]!.layers[0]!
  assert.deepEqual([old.rotateX, old.rotateY], [0, 0])
})
