import { afterEach, describe, expect, it } from 'vitest'
import { IDE_PROTOCOL } from '../src/shared/ide'
import { IdeBridge } from '../src/main/ide/bridge'
import { IdeSession } from '../src/main/ide/session'

const bridges: IdeBridge[] = []

async function startBridge(): Promise<{ bridge: IdeBridge; origin: string; token: string }> {
  const bridge = new IdeBridge({ port: 0 })
  bridges.push(bridge)
  const state = await bridge.start()
  const origin = state.companionUrl?.replace(/\/ide$/, '')
  const token = state.pairingToken
  if (!origin || !token) {
    throw new Error('bridge did not start')
  }
  return { bridge, origin, token }
}

afterEach(async () => {
  while (bridges.length > 0) {
    await bridges.pop()?.stop()
  }
})

describe('IDE bridge failure paths', () => {
  it('keeps pairing tokens out of the public status route', async () => {
    const { origin, token } = await startBridge()
    const status = await fetch(`${origin}/v1/status`)
    const body = await status.json()
    expect(JSON.stringify(body)).not.toContain(token)
    expect(body).not.toHaveProperty('pairingToken')
    expect(body).not.toHaveProperty('sessionToken')
  })

  it('rejects an unsupported protocol and a reused pairing token', async () => {
    const { origin, token } = await startBridge()
    const unsupported = await fetch(`${origin}/v1/handshake`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ protocol: 'other/1', token, client: 'ide' })
    })
    expect(unsupported.status).toBe(400)

    const first = await fetch(`${origin}/v1/handshake`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ protocol: IDE_PROTOCOL, token, client: 'ide' })
    })
    expect(first.status).toBe(200)

    const reused = await fetch(`${origin}/v1/handshake`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ protocol: IDE_PROTOCOL, token, client: 'ide' })
    })
    expect(reused.status).toBe(409)
  })

  it('rejects a bad session token after a successful handshake', async () => {
    const { origin, token } = await startBridge()
    await fetch(`${origin}/v1/handshake`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ protocol: IDE_PROTOCOL, token, client: 'ide' })
    })
    const response = await fetch(`${origin}/v1/browser`, {
      headers: { authorization: 'Bearer wrong-session' }
    })
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: 'Invalid session token.' })
  })

  it('rejects malformed JSON and an unknown route', async () => {
    const { origin } = await startBridge()
    const bad = await fetch(`${origin}/v1/handshake`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'not-json'
    })
    expect(bad.status).toBe(400)

    const missing = await fetch(`${origin}/v1/unknown`)
    expect(missing.status).toBe(404)
  })

  it('lets the browser disconnect without a session token', () => {
    const session = new IdeSession({ createToken: () => 'token' })
    session.beginPairing()
    session.handshake('token', 'ide', IDE_PROTOCOL)
    expect(session.disconnect().status).toBe('disconnected')
    expect(() => session.publishBrowserPayload({
      page: null,
      chrome: null,
      preview: 'x',
      assistantReply: '',
      sentAt: 1
    })).toThrow(/Connect an IDE/)
  })

  it('returns IDE context to a connected client', async () => {
    const { origin, token } = await startBridge()
    const handshake = await fetch(`${origin}/v1/handshake`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ protocol: IDE_PROTOCOL, token, client: 'ide' })
    })
    const session = (await handshake.json()) as { sessionToken: string }
    await fetch(`${origin}/v1/ide-context`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${session.sessionToken}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({ workspace: 'lightspeed', file: 'src/main/index.ts', selection: '', notes: '' })
    })
    const read = await fetch(`${origin}/v1/ide-context`, {
      headers: { authorization: `Bearer ${session.sessionToken}` }
    })
    expect(await read.json()).toMatchObject({ workspace: 'lightspeed', file: 'src/main/index.ts' })
  })
})
