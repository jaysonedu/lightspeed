import { app, ipcMain, safeStorage, type BrowserWindow } from 'electron'
import type { AssistantSettingsUpdate } from '../../shared/assistant'
import type { ContextRequest, SendAssistantPayload } from '../../shared/context'
import { IPC_CHANNELS } from '../../shared/ipc'
import { sessionFor } from '../browser/register-ipc'
import { collectAssistantContext } from '../context/collect'
import { IdeContextReviews, type IdeSource } from '../context/ide-context'
import { sanitizeChromeControl } from '../context/sanitize'
import { ChatSession } from './chat-session'
import { AssistantConfigStore } from './config'
import { createProvider } from './registry'
import { createSecretStorage } from './secret-storage'

let session: ChatSession | null = null

function requireSession(): ChatSession {
  if (!session) {
    throw new Error('The assistant is not ready.')
  }
  return session
}

function readSendPayload(value: unknown): SendAssistantPayload {
  if (typeof value === 'string') {
    return { prompt: value }
  }
  if (!value || typeof value !== 'object') {
    throw new Error('The assistant message must be a string.')
  }
  const payload = value as Record<string, unknown>
  if (typeof payload.prompt !== 'string') {
    throw new Error('The assistant message must be a string.')
  }
  return {
    prompt: payload.prompt,
    attachContext: payload.attachContext === true,
    includePage: payload.includePage !== false,
    includeIde: payload.includeIde === true,
    reviewId: typeof payload.reviewId === 'string' ? payload.reviewId : undefined,
    chrome: sanitizeChromeControl(payload.chrome)
  }
}

function readContextRequest(value: unknown): ContextRequest {
  if (!value || typeof value !== 'object') {
    throw new Error('The context request is invalid.')
  }
  const request = value as Record<string, unknown>
  return {
    includePage: request.includePage !== false,
    includeIde: request.includeIde === true,
    chrome: sanitizeChromeControl(request.chrome)
  }
}

function readSettings(value: unknown): AssistantSettingsUpdate {
  if (!value || typeof value !== 'object') {
    throw new Error('Assistant settings are invalid.')
  }
  const input = value as Record<string, unknown>
  const update: AssistantSettingsUpdate = {}
  if (input.provider === 'local' || input.provider === 'hosted') {
    update.provider = input.provider
  }
  for (const field of ['model', 'localBaseUrl', 'hostedBaseUrl', 'hostedApiKey'] as const) {
    const text = input[field]
    if (typeof text === 'string') {
      update[field] = text
    }
  }
  if (input.clearHostedKey === true) {
    update.clearHostedKey = true
  }
  return update
}

export function getAssistantSession(): ChatSession {
  return requireSession()
}

export async function createAssistantSession(): Promise<ChatSession> {
  const store = new AssistantConfigStore(app.getPath('userData'), createSecretStorage(safeStorage))
  session = new ChatSession({
    config: await store.load(),
    createProvider: (config) => createProvider(config),
    persist: (config, update) => store.save(config, update)
  })
  return session
}

export function publishAssistant(window: BrowserWindow, event: unknown): void {
  if (!window.isDestroyed()) {
    window.webContents.send(IPC_CHANNELS.assistantEvent, event)
  }
}

export function registerAssistantIpc(
  getWindows: () => BrowserWindow[],
  ideSource: () => IdeSource | null = () => null
): void {
  const reviews = new IdeContextReviews(ideSource, () => requireSession().getSecrets())

  ipcMain.handle(IPC_CHANNELS.getAssistantState, async () => requireSession().refreshModels())

  ipcMain.handle(IPC_CHANNELS.updateAssistantSettings, async (_event, update: unknown) => {
    return requireSession().updateSettings(readSettings(update))
  })

  ipcMain.handle(IPC_CHANNELS.sendAssistantMessage, async (event, payload: unknown) => {
    const message = readSendPayload(payload)
    if (message.includeIde || message.reviewId !== undefined) {
      const reviewed = reviews.resolve(message.reviewId)
      const reply = requireSession().send(message.prompt, reviewed)
      // send() starts streaming synchronously, so a rejected prompt keeps the review.
      if (requireSession().getSnapshot().status === 'streaming') {
        reviews.release()
      }
      return reply
    }
    if (!message.attachContext && message.prompt.trim()) {
      const session = await sessionFor(event.sender).tracker.contextFor(message.prompt)
      return requireSession().send(message.prompt, null, session)
    }
    const context = message.attachContext
      ? await collectAssistantContext(sessionFor(event.sender).manager, {
          includePage: message.includePage !== false,
          chrome: message.chrome
        }, requireSession().getSecrets())
      : null
    return requireSession().send(message.prompt, context)
  })

  ipcMain.handle(IPC_CHANNELS.previewAssistantContext, async (event, request: unknown) => {
    const manager = sessionFor(event.sender).manager
    const parsed = readContextRequest(request)
    const collect = () => collectAssistantContext(manager, parsed, requireSession().getSecrets())
    if (parsed.includeIde) {
      return reviews.preview(collect)
    }
    reviews.release()
    return collect()
  })

  ipcMain.handle(IPC_CHANNELS.cancelAssistant, () => requireSession().cancel())

  const assistant = requireSession()
  assistant.onEvent((event) => {
    for (const window of getWindows()) {
      publishAssistant(window, event)
    }
  })
}
