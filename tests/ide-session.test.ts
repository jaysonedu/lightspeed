import { describe, expect, it } from 'vitest'
import { IDE_PROTOCOL } from '../src/shared/ide'
import { IdeProtocolError, IdeSession } from '../src/main/ide/session'

function createSession(now = { value: 1_000 }, timeouts?: { handshake?: number; session?: number }): {
  session: IdeSession
  now: { value: number }
} {
  let issued = 0
  const session = new IdeSession({
    handshakeTimeoutMs: timeouts?.handshake ?? 1_000,
    sessionTimeoutMs: timeouts?.session ?? 5_000,
    now: () => now.value,
    createToken: () => {
      issued += 1
      return `token-${issued}`
    }
  })
  return { session, now }
}

describe('IDE session handshake', () => {
  it('connects with a valid pairing token and hides the token afterwards', () => {
    const { session } = createSession()
    const waiting = session.beginPairing()
    expect(waiting.status).toBe('waiting')
    expect(waiting.pairingToken).toBe('token-1')

    const handshake = session.handshake('token-1', 'companion', IDE_PROTOCOL)
    expect(handshake.sessionToken).toBe('token-3')
    expect(session.getPublicState()).toMatchObject({
      status: 'connected',
      pairingToken: null,
      clientName: 'companion',
      sessionId: 'token-2'
    })
  })

  it('rejects a bad pairing token', () => {
    const { session } = createSession()
    session.beginPairing()
    expect(() => session.handshake('wrong-token', 'ide', IDE_PROTOCOL)).toThrow(IdeProtocolError)
    try {
      session.handshake('wrong-token', 'ide', IDE_PROTOCOL)
    } catch (error) {
      expect(error).toMatchObject({ status: 401, message: 'Invalid pairing token.' })
    }
    expect(session.getPublicState().status).toBe('waiting')
  })

  it('expires the pairing window', () => {
    const { session, now } = createSession({ value: 1_000 }, { handshake: 50 })
    session.beginPairing()
    now.value = 1_060
    expect(() => session.handshake('token-1', 'ide', IDE_PROTOCOL)).toThrow(/pairing window expired/)
    expect(session.getPublicState()).toMatchObject({
      status: 'error',
      error: 'The pairing window expired.',
      pairingToken: null
    })
  })

  it('disconnects and rejects later session use', () => {
    const { session } = createSession()
    session.beginPairing()
    const handshake = session.handshake('token-1', 'ide', IDE_PROTOCOL)
    session.disconnect(handshake.sessionToken)
    expect(session.getPublicState().status).toBe('disconnected')
    expect(() => session.readBrowserPayload(handshake.sessionToken)).toThrow(/not connected/)
  })

  it('rejects a bad session token and expires an idle session', () => {
    const { session, now } = createSession({ value: 2_000 }, { session: 40 })
    session.beginPairing()
    const handshake = session.handshake('token-1', 'ide', IDE_PROTOCOL)
    expect(() => session.readBrowserPayload('nope')).toThrow(/Invalid session token/)

    now.value = 2_050
    expect(() => session.readBrowserPayload(handshake.sessionToken)).toThrow(/session expired/)
    expect(session.getPublicState().error).toBe('The IDE session expired.')
  })

  it('stores browser context and IDE context on a live session', () => {
    const { session } = createSession()
    session.beginPairing()
    const handshake = session.handshake('token-1', 'ide', IDE_PROTOCOL)
    session.publishBrowserPayload({
      page: null,
      chrome: null,
      preview: 'Current page\nTitle: Docs',
      assistantReply: 'The docs describe setup.',
      sentAt: 3
    })
    expect(session.readBrowserPayload(handshake.sessionToken)?.assistantReply).toBe('The docs describe setup.')

    session.receiveIdeContext(handshake.sessionToken, {
      workspace: 'lightspeed',
      file: 'src/main/index.ts',
      selection: 'createIdeBridge',
      notes: 'bridge startup'
    })
    expect(session.getPublicState().ideContext?.file).toBe('src/main/index.ts')
  })
})
