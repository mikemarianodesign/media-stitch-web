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

test('a file name cannot leave the workspace', () => {
  const s = new Store('/tmp/x')
  for (const bad of ['..', '.', '', 'a/b', '../x', 'a\\b']) assert.throws(() => s.dir(bad))
  assert.equal(s.dir('My Ad'), join('/tmp/x', 'My Ad'))
})
