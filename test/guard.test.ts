import { join } from 'node:path'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { refusal } from '../src/server/guard.ts'
import { Store } from '../src/server/store.ts'

const ask = (headers: any, method = 'GET') => refusal({ headers: { host: 'localhost:1', ...headers }, method }, 1)

test('a web page cannot drive the server', () => {
  assert.equal(ask({}), null)
  assert.equal(ask({ origin: 'http://localhost:1' }), null)
  assert.ok(ask({ host: 'evil.com:1' }))
  assert.ok(ask({ origin: 'http://localhost.evil.com' }))
  assert.ok(ask({ origin: 'http://localhost:9' }))
  assert.ok(ask({ origin: 'null' }))
  assert.ok(ask({ 'content-type': 'text/plain' }, 'POST'))
  assert.equal(ask({ 'content-type': 'application/json' }, 'POST'), null)
})

test("the Mac's own tailnet name is let in, same-origin over HTTPS only", () => {
  const ts = 'mac.tail1.ts.net:47614'
  assert.equal(ask({ host: ts }), null)
  assert.equal(ask({ host: ts, origin: `https://${ts}` }), null)
  assert.ok(ask({ host: ts, origin: `http://${ts}` }))
  assert.ok(ask({ host: ts, origin: 'https://evil.com' }))
  assert.ok(ask({ host: 'mac.ts.net.evil.com' }))
  assert.ok(ask({ host: 'localhost:1', origin: `https://${ts}` }))
})

test('a file name cannot leave the workspace', () => {
  const s = new Store('/tmp/x')
  for (const bad of ['..', '.', '', '../x', 'a\\b', 'a/b/c', 'a/..', 'a/.x', '/a', 'a/']) assert.throws(() => s.dir(bad))
  assert.equal(s.dir('My Ad'), join('/tmp/x', 'My Ad'))
  // One project deep is allowed.
  assert.equal(s.dir('Brand/My Ad'), join('/tmp/x', 'Brand', 'My Ad'))
})
