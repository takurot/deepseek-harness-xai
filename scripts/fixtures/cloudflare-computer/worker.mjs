import { Workspace } from '@cloudflare/computer'
import { CodemodeBackend } from '@cloudflare/computer/backends/codemode'
import { DurableObject } from 'cloudflare:workers'

const root = '/workspace'
const path = '/workspace/probe.txt'
const content = 'dsh-vfs-probe\n'

const moduleSource = `
  import { readFile } from 'node:fs/promises'

  export default async function () {
    return readFile('/workspace/probe.txt', 'utf8')
  }
`

export class VfsProbe extends DurableObject {
  workspace = new Workspace({
    storage: this.ctx.storage,
    backends: [new CodemodeBackend({
      loader: this.env.LOADER,
      root,
      access: 'read',
      globalOutbound: null,
    })],
  })

  async fetch(request) {
    if (new URL(request.url).pathname === '/codemode') {
      const handle = await this.workspace.runtime.exec(moduleSource, {
        backend: 'codemode', cwd: root, timeoutMs: 3000,
      })
      const result = await handle.result()
      if (result.status !== 'completed' || result.exitCode !== 0 || result.value !== content) {
        return new Response(null, { status: 502 })
      }
      return Response.json({ code: result.value })
    }

    if (request.method === 'POST') {
      await this.workspace.fs.mkdir(root, { recursive: true })
      await this.workspace.fs.writeFile(path, content)
      return new Response(null, { status: 204 })
    }

    try {
      return new Response(await this.workspace.fs.readFile(path, 'utf8'))
    } catch (error) {
      if (error?.code === 'ENOENT') {
        return new Response(null, { status: 404 })
      }
      throw error
    }
  }
}

export default {
  fetch(request, env) {
    const url = new URL(request.url)
    const isVfs = url.pathname === '/vfs'
    if ((!isVfs && url.pathname !== '/codemode') || url.search) {
      return new Response(null, { status: 404 })
    }
    if (request.method !== 'POST' && (!isVfs || request.method !== 'GET')) {
      return new Response(null, { status: 405, headers: { Allow: isVfs ? 'GET, POST' : 'POST' } })
    }
    if (request.body !== null && request.headers.get('Content-Length') !== '0') {
      return new Response(null, { status: 400 })
    }
    return env.PROBE.getByName('fixed-vfs-probe').fetch(request)
  },
}
