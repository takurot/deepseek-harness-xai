import assert from 'node:assert/strict'
import { test } from 'node:test'

const endpoint = 'http://127.0.0.1:19162'

function request(path, init) {
  return fetch(new URL(path, endpoint), { ...init, redirect: 'error' })
}

test('writes the fixed synthetic file to fresh storage', async () => {
  const absent = await request('/vfs')
  assert.equal(absent.status, 404)

  const written = await request('/vfs', { method: 'POST' })
  assert.equal(written.status, 204)
})

test('reads the persisted synthetic file', async () => {
  const read = await request('/vfs')
  assert.equal(read.status, 200)
  assert.equal(await read.text(), 'dsh-vfs-probe\n')
})

test('the fixed Codemode module reads the synthetic VFS file', async () => {
  const response = await request('/codemode', { method: 'POST' })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { code: 'dsh-vfs-probe\n' })
})

test('the probe rejects other paths, unexpected input, and unsupported methods', async () => {
  for (const [path, init, status] of [
    ['/exec', { method: 'POST' }, 404],
    ['/codemode?module=arbitrary', { method: 'POST' }, 404],
    ['/codemode', { method: 'POST', body: 'arbitrary source' }, 400],
    ['/codemode', {}, 405],
    ['/vfs?path=/another-file', {}, 404],
    ['/vfs', { method: 'POST', body: 'arbitrary content' }, 400],
    ['/vfs', { method: 'DELETE' }, 405],
  ]) {
    const response = await request(path, init)
    assert.equal(response.status, status)
    await response.body?.cancel()
  }
})
