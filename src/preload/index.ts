import { contextBridge, ipcRenderer } from 'electron'
import type { LightspeedApi } from '../shared/api'
import type { BrowserSnapshot } from '../shared/browser'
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
  }
}

contextBridge.exposeInMainWorld('lightspeed', api)
