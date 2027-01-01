import { app, BrowserWindow, ipcMain, protocol } from 'electron'
import { APP_ID, getAppInfo } from '../shared/app-info'
import { IPC_CHANNELS } from '../shared/ipc'
import { createMainWindow, loadMainWindow } from './create-window'
import { createAssistantSession, registerAssistantIpc } from './assistant/register-ipc'
import { attachBrowserSession, registerBrowserIpc } from './browser/register-ipc'
import { createBrowserSession } from './browser/session'
import { createIdeBridge, getIdeSource, registerIdeIpc, stopIdeBridge } from './ide/register-ipc'
import { createDownloadServices, registerDownloadIpc } from './downloads/register-ipc'
import { createLibraryStore, registerLibraryIpc } from './library/register-ipc'
import { newTabResponse } from './new-tab-page'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'lightspeed',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true
    }
  }
])

app.setAppUserModelId(APP_ID)

function registerIpc(): void {
  ipcMain.handle(IPC_CHANNELS.getAppInfo, () => getAppInfo())
  registerBrowserIpc()
}

async function openWindow(): Promise<void> {
  const window = createMainWindow()
  const session = await createBrowserSession(window)
  attachBrowserSession(session)
  loadMainWindow(window)
}

app.whenReady().then(async () => {
  protocol.handle('lightspeed', (request) => {
    const url = new URL(request.url)
    if (url.hostname === 'newtab') {
      return newTabResponse()
    }
    return new Response('Not found', { status: 404 })
  })

  await createAssistantSession()
  createIdeBridge()
  createLibraryStore()
  createDownloadServices()
  registerIpc()
  registerAssistantIpc(() => BrowserWindow.getAllWindows(), getIdeSource)
  registerIdeIpc(() => BrowserWindow.getAllWindows())
  registerLibraryIpc(() => BrowserWindow.getAllWindows())
  registerDownloadIpc(() => BrowserWindow.getAllWindows())
  void openWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void openWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  void stopIdeBridge()
})
