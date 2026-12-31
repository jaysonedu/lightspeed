import { describe, expect, it } from 'vitest'
import { defaultConfig, updateConfig } from '../src/main/assistant/config'
import { ChatSession } from '../src/main/assistant/chat-session'
import { FakeProvider } from './helpers/fake-provider'

function createSession(provider = new FakeProvider(), config = defaultConfig()): {
  provider: FakeProvider
  session: ChatSession
} {
  const session = new ChatSession({
    config,
    createProvider: () => provider
  })
  return { provider, session }
}

describe('assistant chat session', () => {
  it('streams a reply from the selected model', async () => {
    const { provider, session } = createSession()
    const tokens: string[] = []
    session.onEvent((event) => {
      if (event.type === 'token') {
        tokens.push(event.text)
      }
    })

    const snapshot = await session.send('Hello')
    expect(tokens).toEqual(['Hel', 'lo'])
    expect(snapshot.messages.map((message) => message.content)).toEqual(['Hello', 'Hello'])
    expect(provider.lastRequest?.model).toBe('llama3.2')
    expect(snapshot.status).toBe('idle')
  })

  it('cancels an in-flight stream', async () => {
    const provider = new FakeProvider()
    provider.chunks = ['one', 'two', 'three']
    provider.delayMs = 40
    const { session } = createSession(provider)

    const pending = session.send('Keep going')
    await new Promise((resolve) => setTimeout(resolve, 50))
    session.cancel()
    const snapshot = await pending

    expect(snapshot.status).toBe('idle')
    expect(snapshot.messages.some((message) => message.content.includes('three'))).toBe(false)
  })

  it('records provider errors', async () => {
    const provider = new FakeProvider()
    provider.error = new Error('local endpoint unavailable')
    const { session } = createSession(provider)

    const snapshot = await session.send('Hello')
    expect(snapshot.status).toBe('error')
    expect(snapshot.error).toBe('local endpoint unavailable')
  })

  it('refuses hosted chat when configuration is missing', async () => {
    const { session } = createSession(new FakeProvider(), updateConfig(defaultConfig(), { provider: 'hosted' }))
    await expect(session.send('Hello')).rejects.toThrow(/API key/)
  })

  it('uses the newly selected model for the next request', async () => {
    const { provider, session } = createSession()
    await session.refreshModels()
    await session.updateSettings({ model: 'mistral' })
    await session.send('Hello')
    expect(provider.lastRequest?.model).toBe('mistral')
    expect(session.getSnapshot().models).toContain('mistral')
  })

  it('sends collected page context to the provider', async () => {
    const { provider, session } = createSession()
    const snapshot = await session.send('What is on this page?', {
      page: {
        url: 'https://example.com/',
        title: 'Example',
        selectedText: 'chosen',
        visibleText: 'Hello from the page',
        empty: false,
        truncated: false,
        error: null
      },
      chrome: {
        id: 'address-input',
        label: 'Address bar',
        role: 'textbox',
        value: 'https://example.com/'
      },
      preview:
        'Chrome control\nLabel: Address bar\nRole: textbox\nValue: https://example.com/\nCurrent page\nTitle: Example\nURL: https://example.com/\nSelected text: chosen\nVisible text: Hello from the page'
    })

    const prompt = provider.lastRequest?.messages[0]?.content ?? ''
    expect(prompt).toContain('Secrets have been redacted.')
    expect(prompt).toContain('Hello from the page')
    expect(prompt).toContain('Address bar')
    expect(prompt).toContain('What is on this page?')
    expect(snapshot.messages[0]?.content).toContain('Hello from the page')
  })

  it('returns the last assistant reply for the IDE bridge', async () => {
    const { session } = createSession()
    expect(session.getLastAssistantReply()).toBe('')
    await session.send('Hello')
    expect(session.getLastAssistantReply()).toBe('Hello')
  })
})

