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
})
