import type { ChatProvider, StreamChatRequest } from '../../src/main/assistant/provider'
import { abortError } from '../../src/main/assistant/sse'

export class FakeProvider implements ChatProvider {
  readonly id = 'local' as const
  models = ['llama3.2', 'mistral']
  chunks = ['Hel', 'lo']
  error: Error | null = null
  delayMs = 0
  lastRequest: StreamChatRequest | null = null

  async listModels(): Promise<string[]> {
    return [...this.models]
  }

  async *streamChat(request: StreamChatRequest): AsyncIterable<string> {
    this.lastRequest = request
    if (this.error) {
      throw this.error
    }

    for (const chunk of this.chunks) {
      if (request.signal.aborted) {
        throw abortError()
      }
      if (this.delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.delayMs))
      }
      if (request.signal.aborted) {
        throw abortError()
      }
      yield chunk
    }
  }
}
