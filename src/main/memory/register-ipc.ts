import { app, ipcMain, type BrowserWindow } from 'electron'
import type { ProviderId } from '../../shared/assistant'
import { IPC_CHANNELS } from '../../shared/ipc'
import { getAssistantSession } from '../assistant/register-ipc'
import { sessionFor } from '../browser/register-ipc'
import type { TabManager } from '../browser/tab-manager'
import { SessionMemory, type EventKind } from './memory'
import { MemoryPreference } from './preference'
import { SessionTracker } from './tracker'

let preference: MemoryPreference | null = null
let provider: ProviderId = 'local'
const trackers = new Set<SessionTracker>()

function prefs(): MemoryPreference {
  preference ??= new MemoryPreference(app.getPath('userData'))
  return preference
}

export function attachSessionMemory(window: BrowserWindow, manager: TabManager): SessionTracker {
  const chat = getAssistantSession()
  provider = chat.getProvider()
  const memory = new SessionMemory({ enabled: prefs().get(provider), secrets: () => chat.getSecrets() })
  const tracker = new SessionTracker(manager, memory)
  trackers.add(tracker)
  memory.onChange((state) => {
    if (!window.isDestroyed()) window.webContents.send(IPC_CHANNELS.sessionMemoryState, state)
  })
  window.on('closed', () => {
    tracker.dispose()
    memory.clear()
    trackers.delete(tracker)
  })
  return tracker
}

export function recordActivity(kind: EventKind, detail: string): void {
  for (const tracker of trackers) tracker.memory.record(kind, detail)
}

export function clearSessionMemory(): void {
  for (const tracker of trackers) tracker.clear()
  getAssistantSession().forgetSessionContext()
}

export function registerMemoryIpc(): void {
  const chat = getAssistantSession()
  chat.onEvent(() => {
    const next = chat.getProvider()
    if (next === provider) return
    provider = next
    for (const tracker of trackers) tracker.memory.setEnabled(prefs().get(next))
  })

  ipcMain.handle(IPC_CHANNELS.getSessionMemory, (event) => sessionFor(event.sender).tracker.memory.state())
  ipcMain.handle(IPC_CHANNELS.setSessionMemory, (event, enabled: unknown) => {
    if (typeof enabled !== 'boolean') throw new Error('Session tracking must be on or off.')
    provider = chat.getProvider()
    prefs().set(provider, enabled)
    for (const tracker of trackers) tracker.memory.setEnabled(enabled)
    return sessionFor(event.sender).tracker.memory.state()
  })
  ipcMain.handle(IPC_CHANNELS.clearSessionMemory, (event) => {
    clearSessionMemory()
    return sessionFor(event.sender).tracker.memory.state()
  })
}
