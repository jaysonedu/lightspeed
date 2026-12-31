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

  it('reads a final event that arrives without a trailing newline', async () => {
    const tokens: string[] = []
    for await (const token of parseSseStream(streamFrom(['data: {"choices":[{"delta":{"content":"Tail"}}]}']))) {
      tokens.push(token)
    }
    expect(tokens).toEqual(['Tail'])
  })

  it('ignores comments, empty data lines, and malformed JSON', async () => {
    const tokens: string[] = []
    for await (const token of parseSseStream(
      streamFrom([': keep-alive\n', 'data:\n', 'data: not-json\n', 'data: {"choices":[{"text":"Plain"}]}\n', 'data: [DONE]\n'])
    )) {
      tokens.push(token)
    }
    expect(tokens).toEqual(['Plain'])
  })

  it('stops when the request is aborted', async () => {
    const abort = new AbortController()
    abort.abort()
    await expect(async () => {
      for await (const _token of parseSseStream(streamFrom(['data: {"choices":[{"delta":{"content":"Hi"}}]}\n']), abort.signal)) {
        // The parser should fail before yielding tokens.
      }
    }).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('returns an empty token for a payload with no text', () => {
    expect(tokenFromPayload('{"choices":[{}]}')).toBe('')
  })
})
