import { app, ipcMain, type BrowserWindow } from 'electron'
import type { LibraryResult } from '../../shared/library'
import { IPC_CHANNELS } from '../../shared/ipc'
import { LibraryStore } from './store'

let store: LibraryStore | null = null

function requireStore(): LibraryStore {
  if (!store) {
    throw new Error('History and bookmarks are not ready.')
  }
  return store
}

function asResult(run: () => void): LibraryResult {
  const library = requireStore()
  try {
    run()
    return { ok: true, snapshot: library.getSnapshot() }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'The library command failed.',
      snapshot: library.getSnapshot()
    }
  }
}

export function createLibraryStore(directory = app.getPath('userData')): LibraryStore {
  store = new LibraryStore(directory)
  return store
}

export function getLibraryStore(): LibraryStore {
  return requireStore()
}

export function publishLibrary(window: BrowserWindow): void {
  if (!window.isDestroyed()) {
    window.webContents.send(IPC_CHANNELS.libraryState, requireStore().getSnapshot())
  }
}

export function registerLibraryIpc(
  getWindows: () => BrowserWindow[],
  hooks: { onBookmark?: (title: string, url: string) => void; onClearHistory?: () => void } = {}
): void {
  const publish = (): void => {
    for (const window of getWindows()) {
      publishLibrary(window)
    }
  }

  ipcMain.handle(IPC_CHANNELS.getLibraryState, () => requireStore().getSnapshot())

  ipcMain.handle(IPC_CHANNELS.searchHistory, (_event, query: unknown) => {
    return requireStore().searchHistory(typeof query === 'string' ? query : '')
  })

  ipcMain.handle(IPC_CHANNELS.searchBookmarks, (_event, query: unknown) => {
    return requireStore().searchBookmarks(typeof query === 'string' ? query : '')
  })

  ipcMain.handle(IPC_CHANNELS.clearHistory, () => {
    const result = asResult(() => {
      requireStore().clearHistory()
      hooks.onClearHistory?.()
    })
    publish()
    return result
  })

  ipcMain.handle(IPC_CHANNELS.addBookmark, (_event, payload: unknown) => {
    const result = asResult(() => {
      if (!payload || typeof payload !== 'object') {
        throw new Error('The bookmark is missing a page.')
      }
      const value = payload as Record<string, unknown>
      const title = typeof value.title === 'string' ? value.title : ''
      const url = typeof value.url === 'string' ? value.url : ''
      requireStore().addBookmark(title, url)
      hooks.onBookmark?.(title, url)
    })
    publish()
    return result
  })

  ipcMain.handle(IPC_CHANNELS.removeBookmark, (_event, id: unknown) => {
    const result = asResult(() => {
      if (typeof id !== 'string' || !id) {
        throw new Error('The bookmark could not be removed.')
      }
      requireStore().removeBookmark(id)
    })
    publish()
    return result
  })

  ipcMain.handle(IPC_CHANNELS.openLibraryEntry, (_event, payload: unknown) => {
    const library = requireStore()
    if (!payload || typeof payload !== 'object') {
      return { ok: false, error: 'That history or bookmark entry is missing.', url: null }
    }
    const value = payload as Record<string, unknown>
    const id = typeof value.id === 'string' ? value.id : ''
    const kind = value.kind === 'bookmark' ? 'bookmark' : 'history'
    const entry = kind === 'bookmark' ? library.findBookmark(id) : library.findHistory(id)
    if (!entry) {
      return { ok: false, error: 'That history or bookmark entry is no longer saved.', url: null }
    }
    return { ok: true, url: entry.url }
  })
}
