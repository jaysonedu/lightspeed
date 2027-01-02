import { contextBridge, ipcRenderer } from 'electron'
import type { LightspeedApi } from '../shared/api'
import type { AssistantEvent } from '../shared/assistant'
import type { BrowserSnapshot } from '../shared/browser'
import type { ContextRequest, SendAssistantPayload } from '../shared/context'
import type { IdePublicState } from '../shared/ide'
import type { SessionMemoryState } from '../shared/memory'
import type { DownloadSnapshot } from '../shared/downloads'
import type { LibrarySnapshot } from '../shared/library'
import { IPC_CHANNELS } from '../shared/ipc'

const api: LightspeedApi = {
  getAppInfo: () => ipcRenderer.invoke(IPC_CHANNELS.getAppInfo),
  getBrowserState: () => ipcRenderer.invoke(IPC_CHANNELS.getBrowserState),
  createTab: (url) => ipcRenderer.invoke(IPC_CHANNELS.createTab, url),
  closeTab: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.closeTab, tabId),
  activateTab: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.activateTab, tabId),
  navigate: (tabId, input) => ipcRenderer.invoke(IPC_CHANNELS.navigate, { tabId, input }),
  goBack: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.goBack, tabId),
  goForward: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.goForward, tabId),
  reload: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.reload, tabId),
  setViewport: (bounds) => ipcRenderer.invoke(IPC_CHANNELS.setViewport, bounds),
  onBrowserState: (listener) => {
    const wrapped = (_event: unknown, snapshot: BrowserSnapshot): void => {
      listener(snapshot)
    }
    ipcRenderer.on(IPC_CHANNELS.browserState, wrapped)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.browserState, wrapped)
    }
  },
  getAssistantState: () => ipcRenderer.invoke(IPC_CHANNELS.getAssistantState),
  updateAssistantSettings: (update) => ipcRenderer.invoke(IPC_CHANNELS.updateAssistantSettings, update),
  sendAssistantMessage: (payload: string | SendAssistantPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.sendAssistantMessage, payload),
  cancelAssistant: () => ipcRenderer.invoke(IPC_CHANNELS.cancelAssistant),
  previewAssistantContext: (request: ContextRequest) =>
    ipcRenderer.invoke(IPC_CHANNELS.previewAssistantContext, request),
  onAssistantEvent: (listener) => {
    const wrapped = (_event: unknown, payload: AssistantEvent): void => {
      listener(payload)
    }
    ipcRenderer.on(IPC_CHANNELS.assistantEvent, wrapped)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.assistantEvent, wrapped)
    }
  },
  getSessionMemory: () => ipcRenderer.invoke(IPC_CHANNELS.getSessionMemory),
  setSessionMemory: (enabled) => ipcRenderer.invoke(IPC_CHANNELS.setSessionMemory, enabled),
  clearSessionMemory: () => ipcRenderer.invoke(IPC_CHANNELS.clearSessionMemory),
  onSessionMemory: (listener) => {
    const wrapped = (_event: unknown, state: SessionMemoryState): void => {
      listener(state)
    }
    ipcRenderer.on(IPC_CHANNELS.sessionMemoryState, wrapped)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.sessionMemoryState, wrapped)
    }
  },
  getIdeState: () => ipcRenderer.invoke(IPC_CHANNELS.getIdeState),
  connectIde: () => ipcRenderer.invoke(IPC_CHANNELS.connectIde),
  disconnectIde: () => ipcRenderer.invoke(IPC_CHANNELS.disconnectIde),
  sendIdeContext: () => ipcRenderer.invoke(IPC_CHANNELS.sendIdeContext),
  onIdeState: (listener) => {
    const wrapped = (_event: unknown, state: IdePublicState): void => {
      listener(state)
    }
    ipcRenderer.on(IPC_CHANNELS.ideState, wrapped)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.ideState, wrapped)
    }
  },
  getLibraryState: () => ipcRenderer.invoke(IPC_CHANNELS.getLibraryState),
  searchHistory: (query) => ipcRenderer.invoke(IPC_CHANNELS.searchHistory, query),
  searchBookmarks: (query) => ipcRenderer.invoke(IPC_CHANNELS.searchBookmarks, query),
  clearHistory: () => ipcRenderer.invoke(IPC_CHANNELS.clearHistory),
  addBookmark: (title, url) => ipcRenderer.invoke(IPC_CHANNELS.addBookmark, { title, url }),
  removeBookmark: (id) => ipcRenderer.invoke(IPC_CHANNELS.removeBookmark, id),
  openLibraryEntry: (kind, id) => ipcRenderer.invoke(IPC_CHANNELS.openLibraryEntry, { kind, id }),
  onLibraryState: (listener) => {
    const wrapped = (_event: unknown, snapshot: LibrarySnapshot): void => {
      listener(snapshot)
    }
    ipcRenderer.on(IPC_CHANNELS.libraryState, wrapped)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.libraryState, wrapped)
    }
  },
  getDownloadState: () => ipcRenderer.invoke(IPC_CHANNELS.getDownloadState),
  cancelDownload: (id) => ipcRenderer.invoke(IPC_CHANNELS.cancelDownload, id),
  clearDownloads: () => ipcRenderer.invoke(IPC_CHANNELS.clearDownloads),
  openDownload: (id) => ipcRenderer.invoke(IPC_CHANNELS.openDownload, id),
  showDownload: (id) => ipcRenderer.invoke(IPC_CHANNELS.showDownload, id),
  onDownloadState: (listener) => {
    const wrapped = (_event: unknown, snapshot: DownloadSnapshot): void => {
      listener(snapshot)
    }
    ipcRenderer.on(IPC_CHANNELS.downloadState, wrapped)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.downloadState, wrapped)
    }
  }
}

contextBridge.exposeInMainWorld('lightspeed', api)
