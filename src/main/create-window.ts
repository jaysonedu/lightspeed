import { join } from 'node:path'
import { BrowserWindow } from 'electron'
import { resolvePreloadPath } from './preload-path'
import { createMainWindowOptions } from './window-options'

export function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow(
    createMainWindowOptions(resolvePreloadPath(join(__dirname, '../preload')))
  )

  window.on('ready-to-show', () => {
    window.show()
  })

  return window
}

export function loadMainWindow(window: BrowserWindow): void {
  if (process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL)
    return
  }
  void window.loadFile(join(__dirname, '../renderer/index.html'))
}
