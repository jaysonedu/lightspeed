/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_HOSTED_BASE_URL, DEFAULT_LOCAL_BASE_URL } from '../src/shared/assistant'
import { renderAssistant } from '../src/renderer/src/assistant'

describe('assistant panel rendering', () => {
  it('renders streamed messages and the selected local model', () => {
    document.body.innerHTML = `
      <span id="assistant-status"></span>
      <button id="assistant-settings-toggle"></button>
      <form id="assistant-settings"></form>
      <select id="assistant-provider"></select>
      <select id="assistant-model"></select>
      <input id="assistant-local-url" />
      <input id="assistant-hosted-url" />
      <input id="assistant-hosted-key" />
      <button id="assistant-clear-key"></button>
      <div id="assistant-messages"></div>
      <form id="assistant-form"></form>
      <textarea id="assistant-input"></textarea>
      <button id="assistant-send"></button>
      <button id="assistant-stop" hidden></button>
    `

    renderAssistant(
      {
        status: document.getElementById('assistant-status') as HTMLElement,
        settingsToggle: document.getElementById('assistant-settings-toggle') as HTMLButtonElement,
        settingsForm: document.getElementById('assistant-settings') as HTMLFormElement,
        provider: document.getElementById('assistant-provider') as HTMLSelectElement,
        model: document.getElementById('assistant-model') as HTMLSelectElement,
        localUrl: document.getElementById('assistant-local-url') as HTMLInputElement,
        hostedUrl: document.getElementById('assistant-hosted-url') as HTMLInputElement,
        hostedKey: document.getElementById('assistant-hosted-key') as HTMLInputElement,
        clearKey: document.getElementById('assistant-clear-key') as HTMLButtonElement,
        messages: document.getElementById('assistant-messages') as HTMLElement,
        form: document.getElementById('assistant-form') as HTMLFormElement,
        input: document.getElementById('assistant-input') as HTMLTextAreaElement,
        send: document.getElementById('assistant-send') as HTMLButtonElement,
        stop: document.getElementById('assistant-stop') as HTMLButtonElement
      },
      {
        settings: {
          provider: 'local',
          model: 'llama3.2',
          localBaseUrl: DEFAULT_LOCAL_BASE_URL,
          hostedBaseUrl: DEFAULT_HOSTED_BASE_URL,
          hostedConfigured: false
        },
        models: ['llama3.2', 'mistral'],
        messages: [
          { id: '1', role: 'user', content: 'Hello' },
          { id: '2', role: 'assistant', content: 'Hi there' }
        ],
        status: 'idle',
        error: null
      }
    )

    expect(document.getElementById('assistant-status')?.textContent).toContain('llama3.2')
    expect(document.getElementById('assistant-messages')?.textContent).toContain('Hi there')
    expect((document.getElementById('assistant-stop') as HTMLButtonElement).hidden).toBe(true)
  })
})
