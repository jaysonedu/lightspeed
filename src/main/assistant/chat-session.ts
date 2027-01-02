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
import { scrubSecrets } from '../context/redact'
import { sessionMessages } from '../memory/prompt'
import type { ChatProvider, ProviderMessage } from './provider'
import { isAbortError } from './sse'

export type ChatSessionOptions = {
  config: AssistantConfig
  createProvider: (config: AssistantConfig) => ChatProvider
  persist?: (
    config: AssistantConfig,
    update: AssistantSettingsUpdate
  ) => void | AssistantConfig | Promise<void | AssistantConfig>
}

export class ChatSession {
  private config: AssistantConfig
  private messages: ChatMessage[] = []
  private models: string[] = []
  private status: AssistantSnapshot['status'] = 'idle'
  private error: string | null = null
  private abort: AbortController | null = null
  private readonly listeners = new Set<(event: AssistantEvent) => void>()
  private readonly knownSecrets = new Set<string>()
  private pendingUpdate: Promise<unknown> = Promise.resolve()

  constructor(private readonly options: ChatSessionOptions) {
    this.config = options.config
    this.rememberSecret()
    this.models = options.config.model ? [options.config.model] : []
  }

  // Includes keys replaced during this session, which may still appear elsewhere.
  getSecrets(): string[] {
    return [...this.knownSecrets]
  }

  private rememberSecret(): void {
    if (this.config.hostedApiKey) {
      this.knownSecrets.add(this.config.hostedApiKey)
    }
  }

  private scrub(text: string): string {
    return scrubSecrets(text, this.getSecrets())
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
      const listed = (await this.options.createProvider(this.config).listModels()).filter(
        (model) => this.scrub(model) === model
      )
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
    const apply = async (): Promise<void> => {
      const next = updateConfig(this.config, update)
      this.config = (await this.options.persist?.(next, update)) ?? next
      this.rememberSecret()
    }
    const applied = this.pendingUpdate.then(apply)
    this.pendingUpdate = applied.catch(() => undefined)
    await applied
    return this.refreshModels()
  }

  getProvider(): AssistantConfig['provider'] {
    return this.config.provider
  }

  forgetSessionContext(): void {
    for (const message of this.messages) delete message.context
    this.emitSnapshot()
  }

  async send(text: string, context?: AssistantContext | null, sessionContext = ''): Promise<AssistantSnapshot> {
    const prompt = text.trim()
    if (!prompt) {
      throw new Error('Enter a message before sending.')
    }
    if (this.status === 'streaming') {
      throw new Error('Wait for the current reply to finish, or stop it first.')
    }

    assertProviderReady(this.config)

    const content = context?.preview
      ? `${this.scrub(formatContextForPrompt(context))}\n\nQuestion:\n${prompt}`
      : prompt
    const userMessage: ChatMessage = { id: randomUUID(), role: 'user', content }
    const history: ProviderMessage[] = this.messages.map((message) => ({ role: message.role, content: message.content }))
    let outgoing: ProviderMessage[] = [...history, { role: 'user', content }]
    if (sessionContext && !context?.preview) {
      // Only the current turn carries browsing data, which keeps prompts short.
      userMessage.context = this.scrub(sessionContext)
      outgoing = sessionMessages(history, prompt, userMessage.context)
    }
    const assistantMessage: ChatMessage = { id: randomUUID(), role: 'assistant', content: '' }
    this.messages.push(userMessage, assistantMessage)
    this.status = 'streaming'
    this.error = null
    this.abort = new AbortController()
    this.emitSnapshot()

    const provider = this.options.createProvider(this.config)

    const emitText = (text: string): void => {
      if (text) {
        assistantMessage.content += text
        this.emit({ type: 'token', messageId: assistantMessage.id, text })
      }
    }
    let held = ''
    const flush = (): void => {
      emitText(this.scrub(held))
      held = ''
    }

    try {
      for await (const token of provider.streamChat({
        model: this.config.model,
        messages: outgoing,
        signal: this.abort.signal
      })) {
        if (this.abort.signal.aborted) {
          break
        }
        held = this.scrub(held + token)
        // Hold back a tail that could be the start of a key split across chunks.
        const cut = held.length - this.partialSecretLength(held)
        emitText(held.slice(0, cut))
        held = held.slice(cut)
      }
      flush()
      this.status = 'idle'
    } catch (error) {
      flush()
      if (isAbortError(error) || this.abort.signal.aborted) {
        this.status = 'idle'
        this.error = null
        if (!assistantMessage.content) {
          this.messages = this.messages.filter((message) => message.id !== assistantMessage.id)
        }
      } else {
        this.status = 'error'
        this.error = this.scrub(error instanceof Error ? error.message : 'The assistant request failed.')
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

  private partialSecretLength(text: string): number {
    let longest = 0
    for (const secret of this.knownSecrets) {
      for (let length = Math.min(secret.length - 1, text.length); length > longest; length -= 1) {
        if (text.endsWith(secret.slice(0, length))) {
          longest = length
          break
        }
      }
    }
    return longest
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
