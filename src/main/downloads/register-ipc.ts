import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  session,
  shell,
  type DownloadItem,
  type MessageBoxOptions
} from 'electron'
import type { DownloadActionResult } from '../../shared/downloads'
import { sanitizeDownloadFilename } from '../../shared/downloads'
import { IPC_CHANNELS } from '../../shared/ipc'
import { DownloadManager } from './manager'
import { DownloadOpener } from './opener'
import { isInsideDirectory, uniqueDownloadPath } from './paths'
import { DownloadStore } from './store'

let store: DownloadStore | null = null
let manager: DownloadManager | null = null
let downloadDirectory = ''
let opener: DownloadOpener | null = null

async function confirmRiskyOpen(fileName: string): Promise<boolean> {
  const options: MessageBoxOptions = {
    type: 'warning',
    title: 'Open downloaded file?',
    message: `Open "${fileName}"?`,
    detail: 'This type of file can run code or change settings on your computer. Open it only if you trust where it came from.',
    buttons: ['Cancel', 'Open anyway'],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  }
  const parent = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  const { response } = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options)
  return response === 1
}
const reservedPaths = new Set<string>()

function requireStore(): DownloadStore {
  if (!store) {
    throw new Error('Downloads are not ready.')
  }
  return store
}

function requireManager(): DownloadManager {
  if (!manager) {
    throw new Error('Downloads are not ready.')
  }
  return manager
}

function publish(getWindows: () => BrowserWindow[]): void {
  const snapshot = requireStore().getSnapshot()
  for (const window of getWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send(IPC_CHANNELS.downloadState, snapshot)
    }
  }
}

function result(run: () => void): DownloadActionResult {
  const downloads = requireStore()
  try {
    run()
    return { ok: true, snapshot: downloads.getSnapshot() }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'The download command failed.',
      snapshot: downloads.getSnapshot()
    }
  }
}

function attachDownload(item: DownloadItem, getWindows: () => BrowserWindow[], onDone?: (filename: string) => void): void {
  const filename = sanitizeDownloadFilename(item.getFilename() || basename(item.getURL()) || 'download')
  const savePath = uniqueDownloadPath(
    downloadDirectory,
    filename,
    (path) => reservedPaths.has(path) || existsSync(path)
  )
  reservedPaths.add(savePath)
  item.setSavePath(savePath)
  const entry = requireManager().begin({
    filename: basename(savePath),
    url: item.getURL(),
    savePath,
    totalBytes: item.getTotalBytes(),
    cancel: () => item.cancel()
  })
  publish(getWindows)

  item.on('updated', () => {
    requireManager().update(entry.id, item.getReceivedBytes(), item.getTotalBytes())
    publish(getWindows)
  })
  item.once('done', (_event, state) => {
    reservedPaths.delete(savePath)
    const next = state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'interrupted'
    requireManager().finish(entry.id, next)
    if (next === 'completed') onDone?.(basename(savePath))
    publish(getWindows)
  })
}

export function createDownloadServices(
  profileDirectory = app.getPath('userData'),
  filesDirectory = process.env.LIGHTSPEED_DOWNLOAD_DIR?.trim() || join(app.getPath('downloads'), 'Lightspeed')
): void {
  downloadDirectory = filesDirectory
  mkdirSync(downloadDirectory, { recursive: true })
  store = new DownloadStore(profileDirectory)
  manager = new DownloadManager(store, Date.now, randomUUID)
  opener = new DownloadOpener({
    directory: downloadDirectory,
    confirm: confirmRiskyOpen,
    open: (path) => shell.openPath(path)
  })
}

export function registerDownloadIpc(getWindows: () => BrowserWindow[], onDone?: (filename: string) => void): void {
  session.defaultSession.on('will-download', (_event, item) => {
    attachDownload(item, getWindows, onDone)
  })

  ipcMain.handle(IPC_CHANNELS.getDownloadState, () => requireStore().getSnapshot())

  ipcMain.handle(IPC_CHANNELS.cancelDownload, (_event, id: unknown) => {
    const outcome = result(() => {
      if (typeof id !== 'string' || !id) {
        throw new Error('That download could not be cancelled.')
      }
      requireManager().cancel(id)
    })
    publish(getWindows)
    return outcome
  })

  ipcMain.handle(IPC_CHANNELS.clearDownloads, () => {
    const outcome = result(() => {
      requireStore().clearFinished()
    })
    publish(getWindows)
    return outcome
  })

  ipcMain.handle(IPC_CHANNELS.openDownload, async (_event, id: unknown) => {
    try {
      const entry = typeof id === 'string' ? requireStore().find(id) : null
      if (!opener) {
        throw new Error('Downloads are not ready.')
      }
      const opened = await opener.open(entry)
      const snapshot = requireStore().getSnapshot()
      return opened ? { ok: true, snapshot } : { ok: false, declined: true, snapshot }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'The download could not be opened.',
        snapshot: requireStore().getSnapshot()
      }
    }
  })

  ipcMain.handle(IPC_CHANNELS.showDownload, (_event, id: unknown) => {
    return result(() => {
      const entry = typeof id === 'string' ? requireStore().find(id) : null
      if (!entry || !isInsideDirectory(downloadDirectory, entry.savePath)) {
        throw new Error('That download is not on this computer.')
      }
      shell.showItemInFolder(entry.savePath)
    })
  })
}
