import type { ChatRole, ProviderId } from '../../shared/assistant'

export type ProviderMessage = {
  role: ChatRole
  content: string
}

export type StreamChatRequest = {
  model: string
  messages: ProviderMessage[]
  signal: AbortSignal
}

export type ChatProvider = {
  id: ProviderId
  listModels: () => Promise<string[]>
  streamChat: (request: StreamChatRequest) => AsyncIterable<string>
}
