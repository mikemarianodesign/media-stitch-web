// Makes src/core/google-fonts.json again from Google's own list: npm run fonts

import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const text = await (await fetch('https://fonts.google.com/metadata/fonts')).text()
const list: any[] = JSON.parse(text.slice(text.indexOf('{'))).familyMetadataList
const out = list
  // Upright only, and nothing that has no letters in it.
  .map(f => ({ ...f, weights: Object.keys(f.fonts).filter(w => /^\d+$/.test(w)).map(Number).sort((a, b) => a - b) }))
  .filter(f => f.weights.length && f.isOpenSource && !/Emoji|^Adobe Blank|Barcode|^Material/.test(f.family) && /^[\w .'-]+$/.test(f.family))
  .sort((a, b) => a.popularity - b.popularity)
  .map(f => [f.family, f.category, f.weights.join(' '), f.size > 3e6 ? 1 : 0])
if (out.length < 1000) throw new Error(`Only ${out.length} fonts; Google's list has changed`)
await writeFile(join(import.meta.dirname, '../src/core/google-fonts.json'), '[\n' + out.map(f => JSON.stringify(f)).join(',\n') + '\n]\n')
console.log(`${out.length} fonts`)
