import { afterEach, describe, expect, it } from 'vitest'
import { defaultConfig } from '../src/main/assistant/config'
import { ChatSession } from '../src/main/assistant/chat-session'
import { TabManager } from '../src/main/browser/tab-manager'
import { collectAssistantContext } from '../src/main/context/collect'
import { IdeBridge } from '../src/main/ide/bridge'
import { IDE_PROTOCOL } from '../src/shared/ide'
import { FakeProvider } from './helpers/fake-provider'
import { FakeTabHost } from './helpers/fake-tab-host'

const bridges: IdeBridge[] = []

afterEach(async () => {
  while (bridges.length > 0) {
    await bridges.pop()?.stop()
  }
})

describe('main product flow', () => {
  it('opens a page, asks the assistant with redacted context, and exchanges IDE context', async () => {
    const host = new FakeTabHost()
    const manager = new TabManager(host)
    const opened = await manager.createTab('https://example.com/login')
    const tabId = opened.snapshot.activeTabId
    if (!tabId) {
      throw new Error('missing tab')
    }

    host.setPage(tabId, {
      url: 'https://example.com/login',
      title: 'Sign in',
      selectedText: 'Welcome back',
      visibleText: 'Sign in to continue',
      fields: [{ type: 'password', name: 'password', value: 'hunter2', autocomplete: 'current-password' }]
    })

    const context = await collectAssistantContext(manager, { includePage: true })
    expect(context.preview).toContain('Welcome back')
    expect(context.preview).not.toContain('hunter2')

    const provider = new FakeProvider()
    const session = new ChatSession({
      config: defaultConfig(),
      createProvider: () => provider
    })
    const reply = await session.send('What is on this page?', context)
    expect(provider.lastRequest?.messages[0]?.content).toContain('Sign in to continue')
    expect(provider.lastRequest?.messages[0]?.content).not.toContain('hunter2')
    expect(reply.messages.at(-1)?.content).toBe('Hello')

    const bridge = new IdeBridge({ port: 0 })
    bridges.push(bridge)
    const waiting = await bridge.start()
    const origin = waiting.companionUrl?.replace(/\/ide$/, '')
    if (!origin || !waiting.pairingToken) {
      throw new Error('bridge did not start')
    }

    const handshake = await fetch(`${origin}/v1/handshake`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        protocol: IDE_PROTOCOL,
        token: waiting.pairingToken,
        client: 'e2e-ide'
      })
    })
    expect(handshake.status).toBe(200)
    const ideSession = (await handshake.json()) as { sessionToken: string }

    bridge.session.publishBrowserPayload({
      page: context.page,
      chrome: context.chrome,
      preview: context.preview,
      assistantReply: session.getLastAssistantReply(),
      sentAt: Date.now()
    })

    const browserPayload = await fetch(`${origin}/v1/browser`, {
      headers: { authorization: `Bearer ${ideSession.sessionToken}` }
    })
    const payload = (await browserPayload.json()) as { preview: string; assistantReply: string }
    expect(payload.preview).toContain('Sign in')
    expect(payload.preview).not.toContain('hunter2')
    expect(payload.assistantReply).toBe('Hello')

    const posted = await fetch(`${origin}/v1/ide-context`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${ideSession.sessionToken}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        workspace: 'lightspeed',
        file: 'src/renderer/index.html',
        selection: 'Ask about page',
        notes: 'opened from the e2e flow'
      })
    })
    expect(posted.status).toBe(200)
    expect(bridge.getPublicState()).toMatchObject({
      status: 'connected',
      clientName: 'e2e-ide',
      ideContext: { file: 'src/renderer/index.html' }
    })

    const disconnected = await fetch(`${origin}/v1/disconnect`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${ideSession.sessionToken}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({})
    })
    expect(disconnected.status).toBe(200)
    expect(bridge.getPublicState().status).toBe('disconnected')
  })

  it('keeps the browser usable after a failed navigation and a cancelled reply', async () => {
    const host = new FakeTabHost()
    const manager = new TabManager(host)
    const opened = await manager.createTab()
    const tabId = opened.snapshot.activeTabId
    if (!tabId) {
      throw new Error('missing tab')
    }

    host.failNextLoad(tabId, 'ERR_CONNECTION_REFUSED')
    const failed = await manager.navigate(tabId, 'https://offline.example/')
    expect(failed.ok).toBe(false)

    const recovered = await manager.navigate(tabId, 'https://example.com/')
    expect(recovered.ok).toBe(true)

    const provider = new FakeProvider()
    provider.chunks = ['one', 'two', 'three']
    provider.delayMs = 30
    const session = new ChatSession({
      config: defaultConfig(),
      createProvider: () => provider
    })
    const pending = session.send('Keep going')
    await new Promise((resolve) => setTimeout(resolve, 40))
    session.cancel()
    const snapshot = await pending
    expect(snapshot.status).toBe('idle')
    expect(manager.getSnapshot().tabs[0]?.url).toBe('https://example.com/')
  })
})
