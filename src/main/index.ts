import { app, BrowserWindow, ipcMain } from 'electron'
import { APP_ID, getAppInfo } from '../shared/app-info'
import { IPC_CHANNELS } from '../shared/ipc'
import { createMainWindow } from './create-window'

app.setAppUserModelId(APP_ID)

function registerIpc(): void {
  ipcMain.handle(IPC_CHANNELS.getAppInfo, () => getAppInfo())
}

app.whenReady().then(() => {
  registerIpc()
  createMainWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
