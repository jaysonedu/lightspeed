import { describe, expect, it } from 'vitest'
import { parseSseStream, tokenFromPayload } from '../src/main/assistant/sse'

function streamFrom(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk))
      }
      controller.close()
    }
  })
}

describe('assistant streaming parser', () => {
  it('reads completion tokens from server-sent events', async () => {
    const tokens: string[] = []
    for await (const token of parseSseStream(
      streamFrom(['data: {"choices":[{"delta":{"content":"Hel"}}]}\n', 'data: {"choices":[{"delta":{"content":"lo"}}]}\n', 'data: [DONE]\n'])
    )) {
      tokens.push(token)
    }
    expect(tokens).toEqual(['Hel', 'lo'])
  })

  it('surfaces a provider error payload', () => {
    expect(() => tokenFromPayload('{"error":{"message":"model not found"}}')).toThrow(/model not found/)
  })
})
