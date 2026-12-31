import { describe, expect, it } from 'vitest'
import { defaultConfig, updateConfig } from '../src/main/assistant/config'
import { ChatSession } from '../src/main/assistant/chat-session'
import { createProvider } from '../src/main/assistant/registry'
import { OpenAiCompatibleProvider } from '../src/main/assistant/openai-compatible'
import { FakeProvider } from './helpers/fake-provider'

describe('assistant failure paths', () => {
  it('rejects an empty prompt', async () => {
    const session = new ChatSession({
      config: defaultConfig(),
      createProvider: () => new FakeProvider()
    })
    await expect(session.send('   ')).rejects.toThrow(/Enter a message/)
  })

  it('rejects a second send while a reply is streaming', async () => {
    const provider = new FakeProvider()
    provider.delayMs = 40
    const session = new ChatSession({
      config: defaultConfig(),
      createProvider: () => provider
    })
    const pending = session.send('First')
    await new Promise((resolve) => setTimeout(resolve, 10))
    await expect(session.send('Second')).rejects.toThrow(/Wait for the current reply/)
    await pending
  })

  it('keeps earlier turns in the next provider request', async () => {
    const provider = new FakeProvider()
    const session = new ChatSession({
      config: defaultConfig(),
      createProvider: () => provider
    })
    await session.send('Hello')
    await session.send('Again')
    expect(provider.lastRequest?.messages.map((message) => message.content)).toEqual(['Hello', 'Hello', 'Again'])
  })

  it('falls back to the configured model when listing fails', async () => {
    const provider = new FakeProvider()
    provider.listModels = async () => {
      throw new Error('offline')
    }
    const session = new ChatSession({
      config: defaultConfig(),
      createProvider: () => provider
    })
    const snapshot = await session.refreshModels()
    expect(snapshot.models).toEqual(['llama3.2'])
  })

  it('records a hosted configuration error when the key is missing', async () => {
    const session = new ChatSession({
      config: updateConfig(defaultConfig(), { provider: 'hosted' }),
      createProvider: () => new FakeProvider()
    })
    const snapshot = await session.refreshModels()
    expect(snapshot.error).toMatch(/API key/)
  })
})

describe('assistant providers', () => {
  it('builds a local provider without a key and a hosted provider with one', async () => {
    const local = createProvider(defaultConfig(), async () => new Response(JSON.stringify({ data: [] }), { status: 200 }))
    const hosted = createProvider(
      updateConfig(defaultConfig(), { provider: 'hosted', hostedApiKey: 'test-key' }),
      async (_input, init) => {
        expect((init?.headers as Record<string, string>).authorization).toBe('Bearer test-key')
        return new Response(JSON.stringify({ data: [{ id: 'gpt-4o-mini' }] }), { status: 200 })
      }
    )
    expect(local.id).toBe('local')
    expect(hosted.id).toBe('hosted')
    await expect(hosted.listModels()).resolves.toEqual(['gpt-4o-mini'])
  })

  it('turns a chat HTTP failure and an empty stream into provider errors', async () => {
    const failing = new OpenAiCompatibleProvider({
      id: 'local',
      baseUrl: 'http://127.0.0.1:11434/v1',
      fetchImpl: async () => new Response('model missing', { status: 404 })
    })
    await expect(async () => {
      for await (const _token of failing.streamChat({
        model: 'llama3.2',
        messages: [{ role: 'user', content: 'Hi' }],
        signal: new AbortController().signal
      })) {
        // The provider should fail before yielding tokens.
      }
    }).rejects.toThrow(/model missing/)

    const empty = new OpenAiCompatibleProvider({
      id: 'local',
      baseUrl: 'http://127.0.0.1:11434/v1',
      fetchImpl: async () => new Response(null, { status: 200 })
    })
    await expect(async () => {
      for await (const _token of empty.streamChat({
        model: 'llama3.2',
        messages: [{ role: 'user', content: 'Hi' }],
        signal: new AbortController().signal
      })) {
        // The provider should fail before yielding tokens.
      }
    }).rejects.toThrow(/empty stream/)
  })
})
