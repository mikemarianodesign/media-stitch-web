import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { GOOGLE, findFonts, google, nearest } from '../src/core/google.ts'
import { faces, fetchFont, fetched } from '../src/server/google.ts'

test('Google\'s list is whole, popular first, and names are safe as folder names', () => {
  assert.ok(GOOGLE.length > 1500)
  assert.ok(GOOGLE.findIndex(f => f.family === 'Roboto') < 20)
  assert.equal(google.size, GOOGLE.length)
  for (const f of GOOGLE) {
    assert.match(f.family, /^[\w][\w .'-]*$/)
    assert.ok(f.weights.length && f.weights.every(w => w >= 1 && w <= 1000), f.family)
  }
})
test('finding a font puts names that start with the words first', () => {
  assert.equal(findFonts(GOOGLE, ' playfair ')[0]!.family, 'Playfair Display')
  assert.deepEqual(findFonts([{ family: 'Open Sans' }, { family: 'Sansita' }, { family: 'Lora' }], 'sans').map(f => f.family), ['Sansita', 'Open Sans'])
  assert.equal(nearest([300, 400, 600], 900), 600)
})
test('font files come only from Google\'s own address', () => {
  assert.deepEqual(faces(`@font-face { font-family: 'A'; font-style: normal; font-weight: 400; src: url(https://fonts.gstatic.com/s/a/v1/a.ttf) format('truetype'); }
    @font-face { font-weight: 700; src: url(https://fonts.gstatic.com/s/a/v1/b.ttf) }
    @font-face { font-weight: 900; src: url(https://elsewhere.com/c.ttf) }`),
  [{ weight: 400, url: 'https://fonts.gstatic.com/s/a/v1/a.ttf' }, { weight: 700, url: 'https://fonts.gstatic.com/s/a/v1/b.ttf' }])
})
test('only a font on the list is fetched, and one already here is not fetched again', async () => {
  const root = await mkdtemp(join(tmpdir(), 'msw-'))
  for (const bad of ['../../x', 'Not A Font', undefined as any]) await assert.rejects(fetchFont(root, bad), /not on Google Fonts/)
  const dir = join(root, 'fonts/Google Fonts/Roboto')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, '400.ttf'), 'x')
  await fetchFont(root, 'Roboto')
  assert.deepEqual(await fetched(root), [{ family: 'Roboto', weight: 400, path: join(dir, '400.ttf') }])
})
