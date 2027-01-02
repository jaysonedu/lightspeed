import type { AssistantSnapshot, ChatMessage } from '../../shared/assistant'

export type AssistantElements = {
  status: HTMLElement
  settingsToggle: HTMLButtonElement
  settingsForm: HTMLFormElement
  provider: HTMLSelectElement
  model: HTMLSelectElement
  localUrl: HTMLInputElement
  hostedUrl: HTMLInputElement
  hostedKey: HTMLInputElement
  clearKey: HTMLButtonElement
  messages: HTMLElement
  form: HTMLFormElement
  input: HTMLTextAreaElement
  send: HTMLButtonElement
  stop: HTMLButtonElement
}

function requireElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id)
  if (!element) {
    throw new Error(`Missing assistant element #${id}`)
  }
  return element as T
}

export function getAssistantElements(): AssistantElements {
  return {
    status: requireElement('assistant-status'),
    settingsToggle: requireElement('assistant-settings-toggle'),
    settingsForm: requireElement('assistant-settings'),
    provider: requireElement('assistant-provider'),
    model: requireElement('assistant-model'),
    localUrl: requireElement('assistant-local-url'),
    hostedUrl: requireElement('assistant-hosted-url'),
    hostedKey: requireElement('assistant-hosted-key'),
    clearKey: requireElement('assistant-clear-key'),
    messages: requireElement('assistant-messages'),
    form: requireElement('assistant-form'),
    input: requireElement('assistant-input'),
    send: requireElement('assistant-send'),
    stop: requireElement('assistant-stop')
  }
}

export function renderAssistant(elements: AssistantElements, snapshot: AssistantSnapshot): void {
  const providerLabel = snapshot.settings.provider === 'hosted' ? 'Hosted provider' : 'Local model'
  elements.status.textContent = snapshot.error ? snapshot.error : `${providerLabel} · ${snapshot.settings.model}`

  if (document.activeElement !== elements.provider) {
    elements.provider.value = snapshot.settings.provider
  }
  if (document.activeElement !== elements.localUrl) {
    elements.localUrl.value = snapshot.settings.localBaseUrl
  }
  if (document.activeElement !== elements.hostedUrl) {
    elements.hostedUrl.value = snapshot.settings.hostedBaseUrl
  }

  const models = snapshot.models.includes(snapshot.settings.model)
    ? snapshot.models
    : [snapshot.settings.model, ...snapshot.models]
  const current = elements.model.value
  elements.model.replaceChildren()
  for (const model of models) {
    const option = document.createElement('option')
    option.value = model
    option.textContent = model
    elements.model.append(option)
  }
  elements.model.value = snapshot.settings.model || current

  elements.hostedKey.placeholder = snapshot.settings.hostedKeySessionOnly
    ? 'Key kept until Lightspeed closes'
    : snapshot.settings.hostedConfigured
      ? 'Key saved on this computer'
      : 'Stored only on this computer'

  renderMessages(elements.messages, snapshot.messages, snapshot.status === 'streaming')
  elements.send.disabled = snapshot.status === 'streaming'
  elements.stop.hidden = snapshot.status !== 'streaming'
  elements.input.disabled = snapshot.status === 'streaming'
}

export function appendAssistantToken(messages: HTMLElement, messageId: string, text: string): void {
  const bubble = messages.querySelector(`[data-message-id="${messageId}"] .assistant-bubble`)
  if (bubble) {
    bubble.textContent = `${bubble.textContent ?? ''}${text}`
    messages.scrollTop = messages.scrollHeight
  }
}

function renderMessages(container: HTMLElement, messages: ChatMessage[], streaming: boolean): void {
  container.replaceChildren()

  if (messages.length === 0) {
    const empty = document.createElement('p')
    empty.className = 'assistant-empty'
    empty.textContent = 'Ask a question. The local model works without a hosted key.'
    container.append(empty)
    return
  }

  for (const message of messages) {
    const row = document.createElement('article')
    row.className = `assistant-message ${message.role}`
    row.dataset.messageId = message.id

    const label = document.createElement('span')
    label.className = 'assistant-role'
    label.textContent = message.role === 'user' ? 'You' : 'Assistant'

    const bubble = document.createElement('p')
    bubble.className = 'assistant-bubble'
    bubble.textContent = message.content || (streaming && message.role === 'assistant' ? '…' : '')

    row.append(label, bubble)
    if (message.context) {
      const used = document.createElement('details')
      used.className = 'assistant-used-context'
      const summary = document.createElement('summary')
      summary.textContent = 'Session context used'
      const body = document.createElement('pre')
      body.textContent = message.context
      used.append(summary, body)
      row.append(used)
    }
    container.append(row)
  }

  container.scrollTop = container.scrollHeight
}
