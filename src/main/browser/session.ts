import type { BrowserWindow } from 'electron'
import { HOME_URL } from '../../shared/browser'
import { getLibraryStore, publishLibrary } from '../library/register-ipc'
import { VisitRecorder } from '../library/visits'
import { attachSessionMemory } from '../memory/register-ipc'
import type { SessionTracker } from '../memory/tracker'
import { ElectronTabHost } from './electron-tab-host'
import { fallbackViewport, normalizeViewport } from './layout'
import { TabManager } from './tab-manager'

export type BrowserSession = {
  manager: TabManager
  window: BrowserWindow
  tracker: SessionTracker
}

export async function createBrowserSession(window: BrowserWindow): Promise<BrowserSession> {
  const host = new ElectronTabHost(window)
  const manager = new TabManager(host)
  const [width, height] = window.getContentSize()
  manager.setViewport(fallbackViewport(width ?? 0, height ?? 0))

  const publish = (): void => {
    if (!window.isDestroyed()) {
      window.webContents.send('browser:state', manager.getSnapshot())
      const active = manager.getSnapshot()
      const tab = active.tabs.find((item) => item.id === active.activeTabId)
      window.setTitle(tab?.title ? `${tab.title} · Lightspeed` : 'Lightspeed')
    }
  }

  const tracker = attachSessionMemory(window, manager)
  const visits = new VisitRecorder(getLibraryStore())
  manager.onChange(() => {
    publish()
    if (visits.observe(manager.getSnapshot())) {
      publishLibrary(window)
    }
  })

  window.on('resize', () => {
    const [nextWidth, nextHeight] = window.getContentSize()
    manager.setViewport(
      normalizeViewport(fallbackViewport(nextWidth ?? 0, nextHeight ?? 0), nextWidth ?? 0, nextHeight ?? 0)
    )
  })

  window.on('closed', () => {
    manager.destroy()
  })

  await manager.createTab(HOME_URL)
  publish()
  visits.observe(manager.getSnapshot())
  return { manager, window, tracker }
}
