/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest'
import { IDE_PROTOCOL } from '../src/shared/ide'
import { renderIde } from '../src/renderer/src/ide'

describe('IDE panel rendering', () => {
  it('shows the pairing token while waiting and IDE context when connected', () => {
    document.body.innerHTML = `
      <span id="ide-status"></span>
      <p id="ide-detail"></p>
      <p id="ide-token" hidden></p>
      <pre id="ide-context" hidden></pre>
      <button id="ide-connect"></button>
      <button id="ide-disconnect" hidden></button>
      <button id="ide-send" hidden></button>
    `

    const elements = {
      status: document.getElementById('ide-status') as HTMLElement,
      detail: document.getElementById('ide-detail') as HTMLElement,
      token: document.getElementById('ide-token') as HTMLElement,
      context: document.getElementById('ide-context') as HTMLElement,
      connect: document.getElementById('ide-connect') as HTMLButtonElement,
      disconnect: document.getElementById('ide-disconnect') as HTMLButtonElement,
      send: document.getElementById('ide-send') as HTMLButtonElement
    }

    renderIde(elements, {
      status: 'waiting',
      protocol: IDE_PROTOCOL,
      companionUrl: 'http://127.0.0.1:4310/ide',
      pairingToken: 'pair-token',
      handshakeExpiresAt: 1,
      sessionId: null,
      clientName: null,
      error: null,
      ideContext: null,
      lastSentAt: null
    })

    expect(elements.status.textContent).toBe('Waiting for handshake')
    expect(elements.token.hidden).toBe(false)
    expect(elements.token.textContent).toBe('pair-token')

    renderIde(elements, {
      status: 'connected',
      protocol: IDE_PROTOCOL,
      companionUrl: 'http://127.0.0.1:4310/ide',
      pairingToken: null,
      handshakeExpiresAt: null,
      sessionId: 'session',
      clientName: 'companion',
      error: null,
      ideContext: {
        workspace: 'lightspeed',
        file: 'README.md',
        selection: 'Connect',
        notes: ''
      },
      lastSentAt: 2
    })

    expect(elements.status.textContent).toBe('Connected')
    expect(elements.send.hidden).toBe(false)
    expect(elements.context.textContent).toContain('README.md')
    expect(elements.token.hidden).toBe(true)
  })
})
