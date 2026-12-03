// The public demo's private agent door (ADR 0023): tokens reach only their own sandbox, and only on the private Host.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEMO_EMAIL, DEMO_PASSWORD } from '../../shared/demo'
import { buildDemoGolden } from '../../server/services/demo-golden'
import { startServer, type TestServer } from './server'

const PASS_SECRET = '1x0000000000000000000000000000000AA'
const DOOR_HOST = 'demo-agent.internal'

function rmTree(dir: string) {
  spawnSync('chmod', ['-R', 'u+w', dir])
  rmSync(dir, { recursive: true, force: true })
}

function startVerifyStub(): Promise<{ url: string; close(): Promise<void> }> {
  const server = http.createServer((req, res) => {
    req.on('data', () => {})
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ success: true, hostname: 'example.com' }))
    })
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as { port: number }).port
      resolve({ url: `http://127.0.0.1:${port}/siteverify`, close: () => new Promise((done) => server.close(() => done())) })
    })
  })
}

/** Raw HTTP so the Host header can be set the way the private nginx listener sets it. */
function raw(baseUrl: string, method: string, path: string, opts: { host?: string; headers?: Record<string, string>; body?: unknown } = {}) {
  const url = new URL(path, baseUrl)
  const payload = opts.body === undefined ? undefined : JSON.stringify(opts.body)
  return new Promise<{ status: number; body: any; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
    const req = http.request(
      { hostname: url.hostname, port: url.port, path: url.pathname + url.search, method, headers: { ...(opts.host ? { host: opts.host } : {}), ...(payload ? { 'content-type': 'application/json' } : {}), ...(opts.headers ?? {}) } },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString()
          let body: any = text
          try {
            body = JSON.parse(text)
          } catch {}
          resolve({ status: res.statusCode ?? 0, body, headers: res.headers })
        })
      },
    )
    req.on('error', reject)
    if (payload) req.write(payload)
    req.end()
  })
}

class Visitor {
  cookies = new Map<string, string>()
  constructor(private baseUrl: string, private ip: string) {}
  async req(method: string, path: string, body?: unknown) {
    const headers: Record<string, string> = { origin: this.baseUrl, 'x-forwarded-for': this.ip }
    const cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ')
    if (cookie) headers.cookie = cookie
    if (body !== undefined) headers['content-type'] = 'application/json'
    const res = await fetch(`${this.baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0] ?? ''
      const cut = pair.indexOf('=')
      if (cut > 0) this.cookies.set(pair.slice(0, cut), pair.slice(cut + 1))
    }
    const type = res.headers.get('content-type') ?? ''
    return { status: res.status, body: (type.includes('json') ? await res.json() : await res.text()) as any }
  }
  get sandbox() {
    return this.cookies.get('sb_demo') ?? ''
  }
}

const mcpCall = (baseUrl: string, token: string, method: string, params?: unknown, extra: { host?: string; headers?: Record<string, string> } = {}) =>
  raw(baseUrl, 'POST', '/agent/mcp', { host: extra.host ?? DOOR_HOST, headers: { authorization: `Bearer ${token}`, ...(extra.headers ?? {}) }, body: { jsonrpc: '2.0', id: 1, method, params } })

describe('demo agent door', () => {
  let door: TestServer
  let closed: TestServer
  let stub: { url: string; close(): Promise<void> }
  const root = join(tmpdir(), `sb-demo-door-${process.pid}`)
  const closedRoot = join(tmpdir(), `sb-demo-door-closed-${process.pid}`)

  beforeAll(async () => {
    stub = await startVerifyStub()
    rmTree(root)
    rmTree(closedRoot)
    await buildDemoGolden(root, { readOnly: true })
    mkdirSync(closedRoot, { recursive: true })
    spawnSync('cp', ['-a', join(root, 'golden'), join(closedRoot, 'golden')], { encoding: 'utf8' })
    const env = {
      SITEBUILDER_DEMO_MODE: '1',
      SITEBUILDER_AGENT_GATEWAY: '1',
      SITEBUILDER_TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
      SITEBUILDER_TURNSTILE_SECRET_KEY: PASS_SECRET,
      SITEBUILDER_TURNSTILE_ALLOW_STUB: '1',
      SITEBUILDER_TURNSTILE_VERIFY_URL: stub.url,
      SITEBUILDER_TURNSTILE_DISABLED: '',
    }
    door = await startServer({ ...env, SITEBUILDER_DEMO_ROOT: root, SITEBUILDER_DEMO_AGENT_HOST: DOOR_HOST, SITEBUILDER_DEMO_AGENT_ORIGIN: 'https://skewstone-demo.example.ts.net:8446' }, { seed: false })
    closed = await startServer({ ...env, SITEBUILDER_DEMO_ROOT: closedRoot }, { seed: false })
  }, 180_000)

  afterAll(async () => {
    await Promise.all([door, closed].filter(Boolean).map((s) => s.stop()))
    await stub?.close()
    rmTree(root)
    rmTree(closedRoot)
  })

  const signIn = async (server: TestServer, ip: string) => {
    const v = new Visitor(server.baseUrl, ip)
    const r = await v.req('POST', '/api/v1/auth/login', { email: DEMO_EMAIL, password: DEMO_PASSWORD, turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX' })
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    return v
  }

  it('keeps tokens locked and the gateway closed when no private door is configured', async () => {
    const v = await signIn(closed, '203.0.113.90')
    expect((await v.req('POST', '/api/v1/agent/tokens', { name: 'Claude' })).status).toBe(403)
    const list = await v.req('GET', '/api/v1/agent/tokens')
    expect(list.body).toMatchObject({ gatewayEnabled: false, privateDoor: false, agentOrigin: null })
    expect((await raw(closed.baseUrl, 'POST', '/agent/mcp', { host: DOOR_HOST, body: {} })).status).toBe(404)
  })

  it('lets a visitor make a capped token that reaches only their own sandbox, only on the private Host', async () => {
    const a = await signIn(door, '203.0.113.91')
    const b = await signIn(door, '203.0.113.92')
    expect(a.sandbox).not.toBe(b.sandbox)

    const listed = await a.req('GET', '/api/v1/agent/tokens')
    expect(listed.body).toMatchObject({ gatewayEnabled: true, privateDoor: true, agentOrigin: 'https://skewstone-demo.example.ts.net:8446' })
    const made = await a.req('POST', '/api/v1/agent/tokens', { name: 'Claude Code', access: 'draft', limits: { readPerMinute: 5000, writePerMinute: 5 } })
    expect(made.status, JSON.stringify(made.body)).toBe(200)
    const secret = made.body.secret as string
    expect(secret.startsWith(`sbt_d${a.sandbox}_`)).toBe(true)
    expect(made.body.token.limits).toEqual({ readPerMinute: 60, writePerMinute: 5, publishPerHour: 10, publishPerDay: 20 })
    expect(Date.parse(made.body.token.expiresAt) - Date.now()).toBeLessThanOrEqual(24 * 60 * 60 * 1000 + 5_000)

    // A public hostname never reaches the gateway, even with a good token.
    expect((await mcpCall(door.baseUrl, secret, 'tools/list', undefined, { host: '127.0.0.1' })).status).toBe(404)
    expect((await mcpCall(door.baseUrl, secret, 'tools/list', undefined, { host: 'demo-admin.skewstone.com' })).status).toBe(404)
    expect((await mcpCall(door.baseUrl, secret, 'tools/list', undefined, { host: '127.0.0.1', headers: { 'x-forwarded-host': DOOR_HOST } })).status).toBe(404)

    // Visitor A renames their home page; B renames theirs. The token sees only A's copy, even with B's cookie attached.
    const rename = async (v: Visitor, title: string) => {
      const pages = await v.req('GET', '/api/v1/pages')
      const home = pages.body.items.find((p: { path: string }) => p.path === '/')
      const page = await v.req('GET', `/api/v1/pages/${home.id}`)
      expect((await v.req('POST', `/api/v1/pages/${home.id}/ops`, { baseRevision: page.body.revision, ops: [{ op: 'set_meta', title }] })).status).toBe(200)
    }
    await rename(a, 'Pantry of visitor A')
    await rename(b, 'Pantry of visitor B')
    const init = await mcpCall(door.baseUrl, secret, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
    expect(init.status).toBe(200)
    expect(init.body.result.serverInfo.name).toBe('sitebuilder')
    const pages = await mcpCall(door.baseUrl, secret, 'tools/call', { name: 'list_pages', arguments: {} }, { headers: { cookie: `sb_demo=${b.sandbox}` } })
    expect(pages.status).toBe(200)
    const text = JSON.stringify(pages.body.result)
    expect(text).toContain('Pantry of visitor A')
    expect(text).not.toContain('Pantry of visitor B')
    expect(pages.headers['set-cookie']).toBeUndefined()

    // A's secret with B's sandbox id is not a token in B's sandbox. Made-up and normal-format tokens fail too.
    const forged = secret.replace(a.sandbox, b.sandbox)
    expect((await mcpCall(door.baseUrl, forged, 'tools/list')).status).toBe(401)
    expect((await mcpCall(door.baseUrl, `sbt_d${'0'.repeat(32)}_${'x'.repeat(43)}`, 'tools/list')).status).toBe(401)
    expect((await mcpCall(door.baseUrl, 'sbt_notademotokenatall', 'tools/list')).status).toBe(401)
    expect((await mcpCall(door.baseUrl, `sbt_d${'../golden'.padEnd(32, 'a')}_${'x'.repeat(43)}`, 'tools/list')).status).toBe(401)

    // At most three active tokens per sandbox.
    for (let i = 0; i < 2; i++) expect((await a.req('POST', '/api/v1/agent/tokens', { name: `Spare ${i}` })).status).toBe(200)
    const fourth = await a.req('POST', '/api/v1/agent/tokens', { name: 'One too many' })
    expect(fourth.status).toBe(400)
    // Webhooks still stay off: they would send requests out of the demo.
    expect((await a.req('PUT', '/api/v1/agent/webhook', { url: 'https://example.org/hook' })).status).toBe(403)

    // The token dies with the sandbox.
    expect((await a.req('POST', '/api/v1/demo/reset', {})).status).toBe(200)
    expect((await mcpCall(door.baseUrl, secret, 'tools/list')).status).toBe(401)
    const sandboxes = readdirSync(join(root, 'sandboxes')).filter((id) => existsSync(join(root, 'sandboxes', id, 'sitebuilder.db')))
    expect(sandboxes).toContain(b.sandbox)
  })
})
