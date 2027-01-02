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
import { claimSingleInstance, quitWithDeadline } from './lifecycle'
import { clearSessionMemory, recordActivity, registerMemoryIpc } from './memory/register-ipc'
import { cleanUrl } from './memory/sanitize'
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

let ready = false
let relaunchAfterQuit: (() => void) | undefined

async function openWindow(): Promise<void> {
  const window = createMainWindow()
  const session = await createBrowserSession(window)
  attachBrowserSession(session)
  loadMainWindow(window)
}

const primary = claimSingleInstance(
  app,
  () => BrowserWindow.getAllWindows(),
  () => {
    if (ready) void openWindow()
    else relaunchAfterQuit?.()
  }
)

if (primary) app.whenReady().then(async () => {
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
  registerMemoryIpc()
  registerLibraryIpc(() => BrowserWindow.getAllWindows(), {
    onBookmark: (title, url) => recordActivity('bookmark', title || cleanUrl(url)),
    onClearHistory: clearSessionMemory
  })
  registerDownloadIpc(() => BrowserWindow.getAllWindows(), (filename) => recordActivity('download', filename))
  ready = true
  void openWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void openWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    ready = false
    relaunchAfterQuit = quitWithDeadline(app)
  }
})

app.on('before-quit', () => {
  ready = false
  void stopIdeBridge().catch(() => undefined)
})
