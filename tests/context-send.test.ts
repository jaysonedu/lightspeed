import { describe, expect, it } from 'vitest'
import { defaultConfig } from '../src/main/assistant/config'
import { ChatSession } from '../src/main/assistant/chat-session'
import { TabManager } from '../src/main/browser/tab-manager'
import { collectAssistantContext } from '../src/main/context/collect'
import { FakeProvider } from './helpers/fake-provider'
import { FakeTabHost } from './helpers/fake-tab-host'

describe('assistant context send', () => {
  it('collects redacted page context and sends it through a fake provider', async () => {
    const host = new FakeTabHost()
    const manager = new TabManager(host)
    const created = await manager.createTab('https://example.com/account')
    const tabId = created.snapshot.activeTabId
    if (!tabId) {
      throw new Error('missing tab')
    }

    host.setPage(tabId, {
      url: 'https://example.com/account',
      title: 'Account',
      selectedText: '',
      visibleText: 'Signed in as ada',
      fields: [{ type: 'password', name: 'password', value: 'hunter2', autocomplete: 'current-password' }]
    })

    const context = await collectAssistantContext(manager, {
      includePage: true,
      chrome: {
        id: 'assistant-hosted-key',
        label: 'Hosted API key',
        role: 'textbox',
        type: 'password',
        value: 'sk-live-should-not-leak',
        text: ''
      }
    })

    expect(context.preview).toContain('Signed in as ada')
    expect(context.preview).toContain('[redacted]')
    expect(context.preview).not.toContain('hunter2')
    expect(context.preview).not.toContain('sk-live-should-not-leak')

    const provider = new FakeProvider()
    const session = new ChatSession({
      config: defaultConfig(),
      createProvider: () => provider
    })
    await session.send('Summarize this page', context)

    const prompt = provider.lastRequest?.messages[0]?.content ?? ''
    expect(prompt).toContain('Signed in as ada')
    expect(prompt).toContain('Summarize this page')
    expect(prompt).not.toContain('hunter2')
    expect(prompt).not.toContain('sk-live-should-not-leak')
  })
})
