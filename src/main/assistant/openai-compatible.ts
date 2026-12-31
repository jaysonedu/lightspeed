import type { ProviderId } from '../../shared/assistant'
import type { ChatProvider, StreamChatRequest } from './provider'
import { parseSseStream } from './sse'

export type FetchLike = typeof fetch

export type OpenAiCompatibleOptions = {
  id: ProviderId
  baseUrl: string
  apiKey?: string
  fetchImpl?: FetchLike
}

function joinUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
}

export class OpenAiCompatibleProvider implements ChatProvider {
  readonly id: ProviderId
  private readonly baseUrl: string
  private readonly apiKey: string
  private readonly fetchImpl: FetchLike

  constructor(options: OpenAiCompatibleOptions) {
    this.id = options.id
    this.baseUrl = options.baseUrl
    this.apiKey = options.apiKey ?? ''
    this.fetchImpl = options.fetchImpl ?? fetch
  }

  async listModels(): Promise<string[]> {
    const response = await this.fetchImpl(joinUrl(this.baseUrl, 'models'), {
      headers: this.headers()
    })
    if (!response.ok) {
      throw new Error(`The ${this.id} provider could not list models (${response.status}).`)
    }
    const payload = (await response.json()) as { data?: Array<{ id?: string }> }
    return (payload.data ?? []).map((item) => item.id).filter((id): id is string => Boolean(id))
  }

  async *streamChat(request: StreamChatRequest): AsyncIterable<string> {
    const response = await this.fetchImpl(joinUrl(this.baseUrl, 'chat/completions'), {
      method: 'POST',
      headers: {
        ...this.headers(),
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        model: request.model,
        messages: request.messages,
        stream: true
      }),
      signal: request.signal
    })

    if (!response.ok) {
      const detail = await response.text()
      throw new Error(detail.trim() || `The ${this.id} provider returned ${response.status}.`)
    }
    if (!response.body) {
      throw new Error(`The ${this.id} provider returned an empty stream.`)
    }

    yield* parseSseStream(response.body, request.signal)
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = {}
    if (this.apiKey) {
      headers.authorization = `Bearer ${this.apiKey}`
    }
    return headers
  }
}
