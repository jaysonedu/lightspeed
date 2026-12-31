import { randomUUID } from 'node:crypto'
import type {
  AssistantEvent,
  AssistantSettingsUpdate,
  AssistantSnapshot,
  ChatMessage
} from '../../shared/assistant'
import {
  assertProviderReady,
  publicSettings,
  updateConfig,
  type AssistantConfig
} from './config'
import type { AssistantContext } from '../../shared/context'
import { formatContextForPrompt } from '../context/extract'
import type { ChatProvider } from './provider'
import { isAbortError } from './sse'

export type ChatSessionOptions = {
  config: AssistantConfig
  createProvider: (config: AssistantConfig) => ChatProvider
  persist?: (config: AssistantConfig) => void
}

export class ChatSession {
  private config: AssistantConfig
  private messages: ChatMessage[] = []
  private models: string[] = []
  private status: AssistantSnapshot['status'] = 'idle'
  private error: string | null = null
  private abort: AbortController | null = null
  private readonly listeners = new Set<(event: AssistantEvent) => void>()

  constructor(private readonly options: ChatSessionOptions) {
    this.config = options.config
    this.models = options.config.model ? [options.config.model] : []
  }

  onEvent(listener: (event: AssistantEvent) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getLastAssistantReply(): string {
    for (let index = this.messages.length - 1; index >= 0; index -= 1) {
      const message = this.messages[index]
      if (message?.role === 'assistant' && message.content.trim()) {
        return message.content
      }
    }
    return ''
  }

  getSnapshot(): AssistantSnapshot {
    return {
      settings: publicSettings(this.config),
      models: [...this.models],
      messages: this.messages.map((message) => ({ ...message })),
      status: this.status,
      error: this.error
    }
  }

  async refreshModels(): Promise<AssistantSnapshot> {
    try {
      assertProviderReady({
        ...this.config,
        model: this.config.model || 'placeholder'
      })
      const listed = await this.options.createProvider(this.config).listModels()
      this.models = listed.length > 0 ? listed : this.config.model ? [this.config.model] : []
      if (this.config.model && !this.models.includes(this.config.model)) {
        this.models = [this.config.model, ...this.models]
      }
      this.error = null
    } catch (error) {
      this.models = this.config.model ? [this.config.model] : []
      if (this.config.provider === 'hosted' && !this.config.hostedApiKey) {
        this.error = error instanceof Error ? error.message : 'Hosted provider is not configured.'
      }
    }
    this.emitSnapshot()
    return this.getSnapshot()
  }

  async updateSettings(update: AssistantSettingsUpdate): Promise<AssistantSnapshot> {
    this.config = updateConfig(this.config, update)
    this.options.persist?.(this.config)
    return this.refreshModels()
  }

  async send(text: string, context?: AssistantContext | null): Promise<AssistantSnapshot> {
    const prompt = text.trim()
    if (!prompt) {
      throw new Error('Enter a message before sending.')
    }
    if (this.status === 'streaming') {
      throw new Error('Wait for the current reply to finish, or stop it first.')
    }

    assertProviderReady(this.config)

    const content = context?.preview ? `${formatContextForPrompt(context)}\n\nQuestion:\n${prompt}` : prompt
    const userMessage: ChatMessage = { id: randomUUID(), role: 'user', content }
    const assistantMessage: ChatMessage = { id: randomUUID(), role: 'assistant', content: '' }
    this.messages.push(userMessage, assistantMessage)
    this.status = 'streaming'
    this.error = null
    this.abort = new AbortController()
    this.emitSnapshot()

    const provider = this.options.createProvider(this.config)

    try {
      for await (const token of provider.streamChat({
        model: this.config.model,
        messages: this.messages
          .filter((message) => message.id !== assistantMessage.id)
          .map((message) => ({ role: message.role, content: message.content })),
        signal: this.abort.signal
      })) {
        if (this.abort.signal.aborted) {
          break
        }
        assistantMessage.content += token
        this.emit({ type: 'token', messageId: assistantMessage.id, text: token })
      }
      this.status = 'idle'
    } catch (error) {
      if (isAbortError(error) || this.abort.signal.aborted) {
        this.status = 'idle'
        this.error = null
        if (!assistantMessage.content) {
          this.messages = this.messages.filter((message) => message.id !== assistantMessage.id)
        }
      } else {
        this.status = 'error'
        this.error = error instanceof Error ? error.message : 'The assistant request failed.'
        if (!assistantMessage.content) {
          assistantMessage.content = this.error
        }
      }
    } finally {
      this.abort = null
      this.emitSnapshot()
    }

    return this.getSnapshot()
  }

  cancel(): AssistantSnapshot {
    this.abort?.abort()
    return this.getSnapshot()
  }

  private emitSnapshot(): void {
    this.emit({ type: 'snapshot', snapshot: this.getSnapshot() })
  }

  private emit(event: AssistantEvent): void {
    for (const listener of this.listeners) {
      listener(event)
    }
  }
}
