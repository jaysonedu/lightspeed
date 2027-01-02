import { WebContentsView, type BrowserWindow } from 'electron'
import { SECURE_WEB_PREFERENCES, assertSecureWebPreferences } from '../../shared/security'
import type { ViewportBounds } from '../../shared/browser'
import { PAGE_CONTEXT_SCRIPT } from '../context/page-script'
import { MEMORY_PAGE_SCRIPT, MEMORY_WAIT_SELECTION_SCRIPT } from '../memory/page-script'

const MEMORY_WORLD = 1001
import type { TabHandle, TabHost, TabHostEvents } from './tab-host'

const PAGE_PREFERENCES = {
  ...SECURE_WEB_PREFERENCES
}

assertSecureWebPreferences(PAGE_PREFERENCES)

export class ElectronTabHost implements TabHost {
  private readonly views = new Map<string, WebContentsView>()

  constructor(private readonly window: BrowserWindow) {}

  create(id: string, events: TabHostEvents): TabHandle {
    const view = new WebContentsView({
      webPreferences: PAGE_PREFERENCES
    })
    this.views.set(id, view)

    const contents = view.webContents

    const emitHistory = (): void => {
      events.onHistory({
        canGoBack: contents.navigationHistory.canGoBack(),
        canGoForward: contents.navigationHistory.canGoForward()
      })
    }

    contents.on('did-start-loading', () => {
      events.onLoading(true)
    })
    contents.on('did-stop-loading', () => {
      events.onLoading(false)
      events.onUrl(contents.getURL())
      events.onTitle(contents.getTitle())
      emitHistory()
    })
    contents.on('did-navigate', (_event, url) => {
      events.onUrl(url)
      emitHistory()
    })
    contents.on('did-navigate-in-page', (_event, url) => {
      events.onUrl(url)
      emitHistory()
    })
    contents.on('page-title-updated', (_event, title) => {
      events.onTitle(title)
    })
    contents.on('did-fail-load', (_event, errorCode, errorDescription, _validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) {
        return
      }
      events.onFail(errorDescription || `The page failed to load (${errorCode}).`)
    })

    // An isolated world keeps page scripts from tampering with these reads.
    const readIsolated = (code: string): Promise<unknown> =>
      contents.isDestroyed() ? Promise.resolve(null) : contents.executeJavaScriptInIsolatedWorld(MEMORY_WORLD, [{ code }])

    let loads = 0
    let latest: unknown = null
    const watchSelection = (load: number): void => {
      readIsolated(MEMORY_WAIT_SELECTION_SCRIPT).then(
        (value) => {
          if (load !== loads || contents.isDestroyed()) return
          latest = value
          events.onSelection?.()
          watchSelection(load)
        },
        () => undefined
      )
    }
    contents.on('dom-ready', () => {
      loads += 1
      latest = null
      if (/^https?:/.test(contents.getURL())) watchSelection(loads)
    })

    return {
      id,
      readMemory: () => readIsolated(MEMORY_PAGE_SCRIPT),
      readSelection: async () => {
        const value = latest
        latest = null
        return value
      },
      loadURL: async (url) => {
        await contents.loadURL(url)
      },
      goBack: () => {
        if (contents.navigationHistory.canGoBack()) {
          contents.navigationHistory.goBack()
        }
      },
      goForward: () => {
        if (contents.navigationHistory.canGoForward()) {
          contents.navigationHistory.goForward()
        }
      },
      reload: () => {
        contents.reload()
      },
      canGoBack: () => contents.navigationHistory.canGoBack(),
      canGoForward: () => contents.navigationHistory.canGoForward(),
      getURL: () => contents.getURL(),
      getTitle: () => contents.getTitle(),
      readPage: async () => {
        if (contents.isDestroyed()) {
          throw new Error('The page is no longer available.')
        }
        return contents.executeJavaScript(PAGE_CONTEXT_SCRIPT, true)
      },
      setVisible: (visible) => {
        if (visible) {
          if (!this.window.contentView.children.includes(view)) {
            this.window.contentView.addChildView(view)
          }
        } else if (this.window.contentView.children.includes(view)) {
          this.window.contentView.removeChildView(view)
        }
      },
      setBounds: (bounds: ViewportBounds) => {
        view.setBounds(bounds)
      },
      destroy: () => {
        // Tabs are also torn down after the window has closed. Throwing here
        // would stop a clean exit and lose the key that protects saved secrets.
        if (!this.window.isDestroyed() && this.window.contentView.children.includes(view)) {
          this.window.contentView.removeChildView(view)
        }
        if (!contents.isDestroyed()) {
          contents.close()
        }
        this.views.delete(id)
      }
    }
  }
}
