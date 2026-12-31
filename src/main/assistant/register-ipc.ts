import { app, ipcMain, type BrowserWindow } from 'electron'
import type { AssistantSettingsUpdate } from '../../shared/assistant'
import { IPC_CHANNELS } from '../../shared/ipc'
import { ChatSession } from './chat-session'
import { loadConfig, saveConfig } from './config'
import { createProvider } from './registry'

let session: ChatSession | null = null

function requireSession(): ChatSession {
  if (!session) {
    throw new Error('The assistant is not ready.')
  }
  return session
}

function readPrompt(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error('The assistant message must be a string.')
  }
  return value
}

function readSettings(value: unknown): AssistantSettingsUpdate {
  if (!value || typeof value !== 'object') {
    throw new Error('Assistant settings are invalid.')
  }
  return value as AssistantSettingsUpdate
}

export function createAssistantSession(): ChatSession {
  const directory = app.getPath('userData')
  session = new ChatSession({
    config: loadConfig(directory),
    createProvider: (config) => createProvider(config),
    persist: (config) => saveConfig(directory, config)
  })
  return session
}

export function publishAssistant(window: BrowserWindow, event: unknown): void {
  if (!window.isDestroyed()) {
    window.webContents.send(IPC_CHANNELS.assistantEvent, event)
  }
}

export function registerAssistantIpc(getWindows: () => BrowserWindow[]): void {
  ipcMain.handle(IPC_CHANNELS.getAssistantState, async () => requireSession().refreshModels())

  ipcMain.handle(IPC_CHANNELS.updateAssistantSettings, async (_event, update: unknown) => {
    return requireSession().updateSettings(readSettings(update))
  })

  ipcMain.handle(IPC_CHANNELS.sendAssistantMessage, async (_event, prompt: unknown) => {
    return requireSession().send(readPrompt(prompt))
  })

  ipcMain.handle(IPC_CHANNELS.cancelAssistant, () => requireSession().cancel())

  const assistant = requireSession()
  assistant.onEvent((event) => {
    for (const window of getWindows()) {
      publishAssistant(window, event)
    }
  })
}
