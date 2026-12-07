// One photo in, one mask out: see model.ts.

import { createRequire } from 'node:module'
import { join } from 'node:path'

const [home, model] = process.argv.slice(2), ort = createRequire(join(home, 'package.json'))('onnxruntime-node')
const SIDE = 1024, N = SIDE * SIDE, MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225]

const parts = []
for await (const p of process.stdin) parts.push(p)
const photo = Buffer.concat(parts), input = new Float32Array(N * 3)
for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) input[c * N + i] = (photo[i * 3 + c] / 255 - MEAN[c]) / STD[c]

const session = await ort.InferenceSession.create(model, { enableCpuMemArena: false, enableMemPattern: false, logSeverityLevel: 3 })
const out = (await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIDE, SIDE]) }))[session.outputNames.at(-1)].data
process.stdout.write(Uint8Array.from(out, v => Math.round(255 / (1 + Math.exp(-v)))), () => process.exit(0))
