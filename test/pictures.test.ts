import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Settings } from '../src/server/settings.ts'
import { imageStatus } from '../src/server/images.ts'

test('pictures: the source and key are kept, a bad source or key is not, and the file is private', async () => {
  const path = join(await mkdtemp(join(tmpdir(), 'msw-settings-')), 'settings.json')
  const s = new Settings(path)
  assert.equal(s.now.images, 'auto')
  await s.set({ images: 'openai', openaiKey: 'sk-test_0123456789abcdefghij' })
  await s.set({ images: 'dall-e', openaiKey: 'hello' })
  assert.equal(s.now.images, 'openai')
  assert.equal(s.now.openaiKey, 'sk-test_0123456789abcdefghij')
  // Windows has no Unix permission bits: there the file is private by living in the person's own profile.
  if (process.platform !== 'win32') assert.equal((await stat(path)).mode & 0o777, 0o600)
  const again = await new Settings(path).load()
  assert.equal(again.now.openaiKey, 'sk-test_0123456789abcdefghij')
  assert.ok(JSON.parse(await readFile(path, 'utf8')).openaiKey)
})

test('pictures: off, or a key asked for and missing, says where to set it up', async () => {
  const s = new Settings(join(await mkdtemp(join(tmpdir(), 'msw-settings-')), 'settings.json'))
  const was = process.env.OPENAI_API_KEY
  delete process.env.OPENAI_API_KEY
  try {
    await s.set({ images: 'off' })
    let st = await imageStatus(s)
    assert.equal(st.using, null)
    assert.match(st.why, /Settings › Pictures/)
    await s.set({ images: 'openai', openaiKey: '' })
    st = await imageStatus(s)
    assert.equal(st.using, null)
    assert.match(st.why, /no(ne)? .*added|none has been added/i)
    await s.set({ openaiKey: 'sk-test_0123456789abcdefghij' })
    st = await imageStatus(s)
    assert.equal(st.using, 'openai')
    assert.match(st.openai.note, /ending ghij/)
  } finally { if (was !== undefined) process.env.OPENAI_API_KEY = was }
})
