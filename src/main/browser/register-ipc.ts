import { ipcMain, type WebContents } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc'
import type { BrowserResult, BrowserSnapshot } from '../../shared/browser'
import { readNavigateInput, readOptionalUrl, readTabId, readViewport } from './commands'
import { normalizeViewport } from './layout'
import type { BrowserSession } from './session'

const sessions = new Map<number, BrowserSession>()

export function sessionFor(sender: WebContents): BrowserSession {
  const session = sessions.get(sender.id)
  if (!session) {
    throw new Error('No browser session is attached to this window.')
  }
  return session
}

function asFailure(error: unknown, snapshot: BrowserSnapshot): BrowserResult {
  return {
    ok: false,
    error: error instanceof Error ? error.message : 'The browser command failed.',
    snapshot
  }
}

export function attachBrowserSession(session: BrowserSession): void {
  sessions.set(session.window.webContents.id, session)
  session.window.on('closed', () => {
    sessions.delete(session.window.webContents.id)
  })
}

export function registerBrowserIpc(): void {
  ipcMain.handle(IPC_CHANNELS.getBrowserState, (event) => sessionFor(event.sender).manager.getSnapshot())

  ipcMain.handle(IPC_CHANNELS.createTab, async (event, url: unknown) => {
    const { manager } = sessionFor(event.sender)
    try {
      return await manager.createTab(readOptionalUrl(url))
    } catch (error) {
      return asFailure(error, manager.getSnapshot())
    }
  })

  ipcMain.handle(IPC_CHANNELS.closeTab, async (event, tabId: unknown) => {
    const { manager } = sessionFor(event.sender)
    try {
      return await manager.closeTab(readTabId(tabId))
    } catch (error) {
      return asFailure(error, manager.getSnapshot())
    }
  })

  ipcMain.handle(IPC_CHANNELS.activateTab, async (event, tabId: unknown) => {
    const { manager } = sessionFor(event.sender)
    try {
      return await manager.activateTab(readTabId(tabId))
    } catch (error) {
      return asFailure(error, manager.getSnapshot())
    }
  })

  ipcMain.handle(IPC_CHANNELS.navigate, async (event, payload: unknown) => {
    const { manager } = sessionFor(event.sender)
    try {
      const { tabId, input } = readNavigateInput(payload)
      return await manager.navigate(tabId, input)
    } catch (error) {
      return asFailure(error, manager.getSnapshot())
    }
  })

  ipcMain.handle(IPC_CHANNELS.goBack, async (event, tabId: unknown) => {
    const { manager } = sessionFor(event.sender)
    try {
      return await manager.goBack(readTabId(tabId))
    } catch (error) {
      return asFailure(error, manager.getSnapshot())
    }
  })

  ipcMain.handle(IPC_CHANNELS.goForward, async (event, tabId: unknown) => {
    const { manager } = sessionFor(event.sender)
    try {
      return await manager.goForward(readTabId(tabId))
    } catch (error) {
      return asFailure(error, manager.getSnapshot())
    }
  })

  ipcMain.handle(IPC_CHANNELS.reload, async (event, tabId: unknown) => {
    const { manager } = sessionFor(event.sender)
    try {
      return await manager.reload(readTabId(tabId))
    } catch (error) {
      return asFailure(error, manager.getSnapshot())
    }
  })

  ipcMain.handle(IPC_CHANNELS.setViewport, (event, bounds: unknown) => {
    const session = sessionFor(event.sender)
    const viewport = readViewport(bounds)
    const [width, height] = session.window.getContentSize()
    session.manager.setViewport(normalizeViewport(viewport, width ?? 0, height ?? 0))
  })
}
