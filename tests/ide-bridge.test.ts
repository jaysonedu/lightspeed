import { createConnection } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { IDE_PROTOCOL } from '../src/shared/ide'
import { IdeBridge } from '../src/main/ide/bridge'

const bridges: IdeBridge[] = []

async function startBridge(options?: ConstructorParameters<typeof IdeBridge>[0]): Promise<{
  bridge: IdeBridge
  origin: string
}> {
  const bridge = new IdeBridge({ port: 0, ...options })
  bridges.push(bridge)
  const state = await bridge.start()
  const origin = state.companionUrl?.replace(/\/ide$/, '')
  if (!origin) {
    throw new Error('missing companion origin')
  }
  return { bridge, origin }
}

afterEach(async () => {
  while (bridges.length > 0) {
    await bridges.pop()?.stop()
  }
})

describe('IDE bridge HTTP protocol', () => {
  it('serves the companion page and public status', async () => {
    const { origin } = await startBridge()
    const page = await fetch(`${origin}/ide`)
    const script = await fetch(`${origin}/ide.js`)
    const status = await fetch(`${origin}/v1/status`)

    expect(page.status).toBe(200)
    expect(await page.text()).toContain('Lightspeed IDE Bridge')
    expect(script.status).toBe(200)
    expect(await status.json()).toMatchObject({ protocol: IDE_PROTOCOL, status: 'waiting' })
  })

  it('completes a handshake, exchanges context, and disconnects', async () => {
    const { bridge, origin } = await startBridge()
    const token = bridge.getPublicState().pairingToken
    const handshake = await fetch(`${origin}/v1/handshake`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ protocol: IDE_PROTOCOL, token, client: 'test-ide' })
    })
    expect(handshake.status).toBe(200)
    const session = (await handshake.json()) as { sessionToken: string }

    bridge.session.publishBrowserPayload({
      page: null,
      chrome: null,
      preview: 'Current page\nTitle: Example',
      assistantReply: 'Hello from the assistant.',
      sentAt: Date.now()
    })

    const browser = await fetch(`${origin}/v1/browser`, {
      headers: { authorization: `Bearer ${session.sessionToken}` }
    })
    expect(await browser.json()).toMatchObject({
      preview: 'Current page\nTitle: Example',
      assistantReply: 'Hello from the assistant.'
    })

    const posted = await fetch(`${origin}/v1/ide-context`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${session.sessionToken}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        workspace: 'lightspeed',
        file: 'README.md',
        selection: 'Connect',
        notes: 'from the IDE'
      })
    })
    expect(posted.status).toBe(200)
    expect(bridge.getPublicState().ideContext).toMatchObject({ file: 'README.md', notes: 'from the IDE' })

    const disconnected = await fetch(`${origin}/v1/disconnect`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${session.sessionToken}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({})
    })
    expect(disconnected.status).toBe(200)
    expect(bridge.getPublicState().status).toBe('disconnected')
  })

  it('rejects a bad pairing token and a bad session token', async () => {
    const { origin } = await startBridge()
    const badHandshake = await fetch(`${origin}/v1/handshake`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ protocol: IDE_PROTOCOL, token: 'bad-token', client: 'test-ide' })
    })
    expect(badHandshake.status).toBe(401)
    expect(await badHandshake.json()).toEqual({ error: 'Invalid pairing token.' })

    const badSession = await fetch(`${origin}/v1/browser`, {
      headers: { authorization: 'Bearer bad-session' }
    })
    expect(badSession.status).toBe(409)
  })

  it('rejects an expired pairing window', async () => {
    const now = { value: 10_000 }
    const { bridge, origin } = await startBridge({
      handshakeTimeoutMs: 25,
      now: () => now.value
    })
    const token = bridge.getPublicState().pairingToken
    now.value = 10_040
    const response = await fetch(`${origin}/v1/handshake`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ protocol: IDE_PROTOCOL, token, client: 'late-ide' })
    })
    expect(response.status).toBe(408)
    expect(await response.json()).toEqual({ error: 'The pairing window expired.' })
  })

  it('rejects a remote origin', async () => {
    const { origin } = await startBridge()
    const response = await fetch(`${origin}/v1/status`, {
      headers: { origin: 'https://evil.example' }
    })
    expect(response.status).toBe(403)
  })

  it('times out a request that never finishes its body', async () => {
    const { origin } = await startBridge({ requestTimeoutMs: 40 })
    const url = new URL(origin)
    const response = await new Promise<string>((resolve, reject) => {
      const socket = createConnection({ host: url.hostname, port: Number(url.port) }, () => {
        socket.write(
          'POST /v1/handshake HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: 40\r\n\r\n{"protocol":'
        )
      })
      const chunks: Buffer[] = []
      socket.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)))
      socket.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
      socket.on('error', reject)
      setTimeout(() => {
        socket.end()
      }, 200)
    })

    expect(response).toContain('408')
    expect(response).toContain('timed out')
  })
})
