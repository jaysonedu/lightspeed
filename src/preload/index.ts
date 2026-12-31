import { contextBridge, ipcRenderer } from 'electron'
import type { LightspeedApi } from '../shared/api'
import { IPC_CHANNELS } from '../shared/ipc'

const api: LightspeedApi = {
  getAppInfo: () => ipcRenderer.invoke(IPC_CHANNELS.getAppInfo)
}

contextBridge.exposeInMainWorld('lightspeed', api)
