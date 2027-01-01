import type { ViewportBounds } from '../../src/shared/browser'
import type { TabHandle, TabHost, TabHostEvents } from '../../src/main/browser/tab-host'

type FakeTab = {
  id: string
  history: string[]
  index: number
  title: string
  visible: boolean
  bounds: ViewportBounds
  destroyed: boolean
  failNextLoad: string | null
  page: unknown
  pageError: string | null
  events: TabHostEvents
}

export class FakeTabHost implements TabHost {
  readonly tabs = new Map<string, FakeTab>()
  private loadHold: Promise<void> | null = null
  private releaseHold: (() => void) | null = null

  holdLoads(): void {
    if (this.loadHold) {
      return
    }
    this.loadHold = new Promise((resolve) => {
      this.releaseHold = resolve
    })
  }

  releaseLoads(): void {
    this.releaseHold?.()
    this.releaseHold = null
    this.loadHold = null
  }

  create(id: string, events: TabHostEvents): TabHandle {
    const tab: FakeTab = {
      id,
      history: [],
      index: -1,
      title: '',
      visible: false,
      bounds: { x: 0, y: 0, width: 0, height: 0 },
      destroyed: false,
      failNextLoad: null,
      page: {
        url: '',
        title: '',
        selectedText: '',
        visibleText: '',
        fields: []
      },
      pageError: null,
      events
    }
    this.tabs.set(id, tab)

    const emitHistory = (): void => {
      events.onHistory({
        canGoBack: tab.index > 0,
        canGoForward: tab.index >= 0 && tab.index < tab.history.length - 1
      })
    }

    return {
      id,
      loadURL: async (url) => {
        if (tab.destroyed) {
          throw new Error('Tab was destroyed.')
        }
        events.onLoading(true)
        if (this.loadHold) {
          await this.loadHold
        }
        if (tab.destroyed) {
          throw new Error('Tab was destroyed.')
        }
        if (tab.failNextLoad) {
          const error = tab.failNextLoad
          tab.failNextLoad = null
          events.onFail(error)
          throw new Error(error)
        }
        tab.history = tab.history.slice(0, tab.index + 1)
        tab.history.push(url)
        tab.index = tab.history.length - 1
        tab.title = url
        tab.page = {
          url,
          title: url,
          selectedText: '',
          visibleText: url === 'lightspeed://newtab' ? '' : `Visible text for ${url}`,
          fields: []
        }
        events.onUrl(url)
        events.onTitle(tab.title)
        events.onLoading(false)
        emitHistory()
      },
      goBack: () => {
        if (tab.index > 0) {
          tab.index -= 1
          const url = tab.history[tab.index] ?? ''
          tab.title = url
          events.onUrl(url)
          events.onTitle(tab.title)
          emitHistory()
        }
      },
      goForward: () => {
        if (tab.index < tab.history.length - 1) {
          tab.index += 1
          const url = tab.history[tab.index] ?? ''
          tab.title = url
          events.onUrl(url)
          events.onTitle(tab.title)
          emitHistory()
        }
      },
      reload: () => {
        events.onLoading(true)
        events.onLoading(false)
        emitHistory()
      },
      canGoBack: () => tab.index > 0,
      canGoForward: () => tab.index >= 0 && tab.index < tab.history.length - 1,
      getURL: () => tab.history[tab.index] ?? '',
      getTitle: () => tab.title,
      readPage: async () => {
        if (tab.destroyed) {
          throw new Error('The page is no longer available.')
        }
        if (tab.pageError) {
          throw new Error(tab.pageError)
        }
        return tab.page
      },
      setVisible: (visible) => {
        tab.visible = visible
      },
      setBounds: (bounds) => {
        tab.bounds = bounds
      },
      destroy: () => {
        tab.destroyed = true
        tab.visible = false
      }
    }
  }

  failNextLoad(id: string, error: string): void {
    const tab = this.tabs.get(id)
    if (!tab) {
      throw new Error(`Unknown fake tab ${id}`)
    }
    tab.failNextLoad = error
  }

  setPage(id: string, page: unknown): void {
    const tab = this.tabs.get(id)
    if (!tab) {
      throw new Error(`Unknown fake tab ${id}`)
    }
    tab.page = page
  }

  failPageRead(id: string, error: string): void {
    const tab = this.tabs.get(id)
    if (!tab) {
      throw new Error(`Unknown fake tab ${id}`)
    }
    tab.pageError = error
  }
}
