import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { app, ipcMain, session, shell, type BrowserWindow, type DownloadItem } from 'electron'
import type { DownloadActionResult } from '../../shared/downloads'
import { sanitizeDownloadFilename } from '../../shared/downloads'
import { IPC_CHANNELS } from '../../shared/ipc'
import { DownloadManager } from './manager'
import { isInsideDirectory, uniqueDownloadPath } from './paths'
import { DownloadStore } from './store'

let store: DownloadStore | null = null
let manager: DownloadManager | null = null
let downloadDirectory = ''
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

function attachDownload(item: DownloadItem, getWindows: () => BrowserWindow[]): void {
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
}

export function registerDownloadIpc(getWindows: () => BrowserWindow[]): void {
  session.defaultSession.on('will-download', (_event, item) => {
    attachDownload(item, getWindows)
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
      if (!entry || entry.state !== 'completed' || !isInsideDirectory(downloadDirectory, entry.savePath)) {
        throw new Error('That download is not ready to open.')
      }
      const error = await shell.openPath(entry.savePath)
      if (error) {
        throw new Error(error)
      }
      return { ok: true, snapshot: requireStore().getSnapshot() }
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
