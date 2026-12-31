import { describe, expect, it } from 'vitest'
import { OpenAiCompatibleProvider } from '../src/main/assistant/openai-compatible'

describe('OpenAI-compatible provider', () => {
  it('lists models and streams chat without a live network', async () => {
    const calls: Array<{ url: string; body?: string }> = []
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input)
      calls.push({ url, body: typeof init?.body === 'string' ? init.body : undefined })
      if (url.endsWith('/models')) {
        return new Response(JSON.stringify({ data: [{ id: 'llama3.2' }, { id: 'mistral' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      }
      const encoder = new TextEncoder()
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Hi"}}]}\n\n'))
          controller.enqueue(encoder.encode('data: [DONE]\n\n'))
          controller.close()
        }
      })
      return new Response(stream, { status: 200 })
    }

    const provider = new OpenAiCompatibleProvider({
      id: 'local',
      baseUrl: 'http://127.0.0.1:11434/v1',
      fetchImpl
    })

    await expect(provider.listModels()).resolves.toEqual(['llama3.2', 'mistral'])

    const tokens: string[] = []
    for await (const token of provider.streamChat({
      model: 'llama3.2',
      messages: [{ role: 'user', content: 'Hello' }],
      signal: new AbortController().signal
    })) {
      tokens.push(token)
    }

    expect(tokens).toEqual(['Hi'])
    expect(calls[1]?.body).toContain('"model":"llama3.2"')
    expect(calls[1]?.body).toContain('"stream":true')
  })

  it('turns an HTTP failure into a provider error', async () => {
    const provider = new OpenAiCompatibleProvider({
      id: 'hosted',
      baseUrl: 'https://example.invalid/v1',
      apiKey: 'test-key',
      fetchImpl: async () => new Response('nope', { status: 401 })
    })

    await expect(provider.listModels()).rejects.toThrow(/401/)
  })
})
