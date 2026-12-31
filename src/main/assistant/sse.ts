export async function* parseSseStream(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal
): AsyncGenerator<string> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    while (true) {
      if (signal?.aborted) {
        throw abortError()
      }

      const { done, value } = await reader.read()
      if (done) {
        break
      }

      buffer += decoder.decode(value, { stream: true })
      const parts = buffer.split('\n')
      buffer = parts.pop() ?? ''

      for (const rawLine of parts) {
        const token = tokenFromSseLine(rawLine)
        if (token === null) {
          return
        }
        if (token) {
          yield token
        }
      }
    }

    buffer += decoder.decode()
    if (buffer.trim()) {
      const token = tokenFromSseLine(buffer)
      if (token) {
        yield token
      }
    }
  } finally {
    reader.releaseLock()
  }
}

function tokenFromSseLine(rawLine: string): string | null {
  const line = rawLine.trim()
  if (!line.startsWith('data:')) {
    return ''
  }
  const data = line.slice(5).trim()
  if (!data) {
    return ''
  }
  if (data === '[DONE]') {
    return null
  }
  return tokenFromPayload(data)
}

export function tokenFromPayload(data: string): string {
  try {
    const parsed = JSON.parse(data) as {
      choices?: Array<{ delta?: { content?: string }; text?: string }>
      error?: { message?: string }
    }
    if (parsed.error?.message) {
      throw new Error(parsed.error.message)
    }
    return parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.text ?? ''
  } catch (error) {
    if (error instanceof SyntaxError) {
      return ''
    }
    throw error
  }
}

export function abortError(): Error {
  const error = new Error('The assistant request was cancelled.')
  error.name = 'AbortError'
  return error
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.message.includes('cancelled'))
}
