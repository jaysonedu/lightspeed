export type ProviderId = 'local' | 'hosted'

export type ChatRole = 'system' | 'user' | 'assistant'

export type ChatMessage = {
  id: string
  role: Exclude<ChatRole, 'system'>
  content: string
  // Browsing data that was sent along with this message.
  context?: string
}

export type AssistantStatus = 'idle' | 'streaming' | 'error'

export type PublicAssistantSettings = {
  provider: ProviderId
  model: string
  localBaseUrl: string
  hostedBaseUrl: string
  hostedConfigured: boolean
  // True when the key is held in memory only because secure storage is unavailable.
  hostedKeySessionOnly?: boolean
}

export type AssistantSnapshot = {
  settings: PublicAssistantSettings
  models: string[]
  messages: ChatMessage[]
  status: AssistantStatus
  error: string | null
}

export type AssistantSettingsUpdate = {
  provider?: ProviderId
  model?: string
  localBaseUrl?: string
  hostedBaseUrl?: string
  hostedApiKey?: string
  clearHostedKey?: boolean
}

export type AssistantEvent =
  | { type: 'snapshot'; snapshot: AssistantSnapshot }
  | { type: 'token'; messageId: string; text: string }

export const DEFAULT_LOCAL_BASE_URL = 'http://127.0.0.1:11434/v1'
export const DEFAULT_LOCAL_MODEL = 'llama3.2'
export const DEFAULT_HOSTED_BASE_URL = 'https://api.openai.com/v1'
export const DEFAULT_HOSTED_MODEL = 'gpt-4o-mini'
