import { randomUUID } from 'node:crypto'
import type { BrowserResult, BrowserSnapshot, TabSnapshot, ViewportBounds } from '../../shared/browser'
import { HOME_URL } from '../../shared/browser'
import { displayUrl, resolveNavigationInput, titleFromUrl } from '../../shared/url'
import type { TabHandle, TabHost } from './tab-host'

type TabRecord = {
  handle: TabHandle
  snapshot: TabSnapshot
}

export class TabManager {
  private readonly tabs = new Map<string, TabRecord>()
  private readonly order: string[] = []
  private activeTabId: string | null = null
  private viewport: ViewportBounds = { x: 0, y: 0, width: 0, height: 0 }
  private readonly listeners = new Set<(snapshot: BrowserSnapshot) => void>()
  private readonly chains = new Map<string, Promise<unknown>>()
  private readonly actionListeners = new Set<(tabId: string, action: 'back' | 'forward' | 'reload') => void>()
  private readonly selectionListeners = new Set<(tabId: string) => void>()

  constructor(private readonly host: TabHost) {}

  onChange(listener: (snapshot: BrowserSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  onAction(listener: (tabId: string, action: 'back' | 'forward' | 'reload') => void): void {
    this.actionListeners.add(listener)
  }

  onSelection(listener: (tabId: string) => void): void {
    this.selectionListeners.add(listener)
  }

  private acted(tabId: string, action: 'back' | 'forward' | 'reload'): void {
    for (const listener of this.actionListeners) listener(tabId, action)
  }

  getSnapshot(): BrowserSnapshot {
    return {
      tabs: this.order.map((id) => {
        const tab = this.tabs.get(id)
        if (!tab) {
          throw new Error(`Missing tab ${id}`)
        }
        return { ...tab.snapshot }
      }),
      activeTabId: this.activeTabId
    }
  }

  async createTab(input?: string): Promise<BrowserResult> {
    const resolved = resolveNavigationInput(input ?? '')
    if (!resolved.ok) {
      return this.fail(resolved.error)
    }

    const id = randomUUID()
    const handle = this.host.create(id, {
      onUrl: (url) => this.patch(id, { url, title: this.tabs.get(id)?.snapshot.title || titleFromUrl(url), error: null }),
      onTitle: (title) => this.patch(id, { title: title.trim() || titleFromUrl(this.tabs.get(id)?.snapshot.url ?? '') }),
      onLoading: (isLoading) => this.patch(id, { isLoading }),
      onHistory: ({ canGoBack, canGoForward }) => this.patch(id, { canGoBack, canGoForward }),
      onFail: (error) => this.patch(id, { error, isLoading: false }),
      onSelection: () => {
        for (const listener of this.selectionListeners) listener(id)
      }
    })

    this.tabs.set(id, {
      handle,
      snapshot: {
        id,
        url: resolved.url,
        title: titleFromUrl(resolved.url),
        isLoading: true,
        canGoBack: false,
        canGoForward: false,
        error: null
      }
    })
    this.order.push(id)
    handle.setBounds(this.viewport)
    await this.activateTab(id)
    const loaded = await this.runExclusive(id, () => this.load(id, resolved.url))
    return loaded ? this.ok() : this.fail(this.tabs.get(id)?.snapshot.error ?? 'The page failed to load.')
  }

  async closeTab(tabId: string): Promise<BrowserResult> {
    const tab = this.tabs.get(tabId)
    if (!tab) {
      return this.fail('That tab is no longer open.')
    }

    const index = this.order.indexOf(tabId)
    tab.handle.destroy()
    this.tabs.delete(tabId)
    this.chains.delete(tabId)
    this.order.splice(index, 1)

    if (this.order.length === 0) {
      this.activeTabId = null
      return this.createTab(HOME_URL)
    }

    if (this.activeTabId === tabId) {
      const nextId = this.order[Math.max(0, index - 1)] ?? this.order[0]
      if (!nextId) {
        return this.createTab(HOME_URL)
      }
      return this.activateTab(nextId)
    }

    this.emit()
    return this.ok()
  }

  async activateTab(tabId: string): Promise<BrowserResult> {
    const tab = this.tabs.get(tabId)
    if (!tab) {
      return this.fail('That tab is no longer open.')
    }

    for (const [id, record] of this.tabs) {
      record.handle.setVisible(id === tabId)
      if (id === tabId) {
        record.handle.setBounds(this.viewport)
      }
    }

    this.activeTabId = tabId
    this.emit()
    return this.ok()
  }

  async navigate(tabId: string, input: string): Promise<BrowserResult> {
    const tab = this.tabs.get(tabId)
    if (!tab) {
      return this.fail('That tab is no longer open.')
    }

    const resolved = resolveNavigationInput(input)
    if (!resolved.ok) {
      return this.fail(resolved.error)
    }

    return this.runExclusive(tabId, async () => {
      const loaded = await this.load(tabId, resolved.url)
      return loaded ? this.ok() : this.fail(this.tabs.get(tabId)?.snapshot.error ?? 'The page failed to load.')
    })
  }

  async goBack(tabId: string): Promise<BrowserResult> {
    return this.runExclusive(tabId, async () => {
      const tab = this.tabs.get(tabId)
      if (!tab) {
        return this.fail('That tab is no longer open.')
      }
      if (!tab.handle.canGoBack()) {
        return this.fail('This tab has no earlier page.')
      }
      this.acted(tabId, 'back')
      tab.handle.goBack()
      this.refreshHistory(tabId)
      return this.ok()
    })
  }

  async goForward(tabId: string): Promise<BrowserResult> {
    return this.runExclusive(tabId, async () => {
      const tab = this.tabs.get(tabId)
      if (!tab) {
        return this.fail('That tab is no longer open.')
      }
      if (!tab.handle.canGoForward()) {
        return this.fail('This tab has no later page.')
      }
      this.acted(tabId, 'forward')
      tab.handle.goForward()
      this.refreshHistory(tabId)
      return this.ok()
    })
  }

  async reload(tabId: string): Promise<BrowserResult> {
    return this.runExclusive(tabId, async () => {
      const tab = this.tabs.get(tabId)
      if (!tab) {
        return this.fail('That tab is no longer open.')
      }
      this.acted(tabId, 'reload')
      tab.snapshot = { ...tab.snapshot, isLoading: true, error: null }
      tab.handle.reload()
      this.emit()
      return this.ok()
    })
  }

  setViewport(bounds: ViewportBounds): void {
    this.viewport = bounds
    const active = this.activeTabId ? this.tabs.get(this.activeTabId) : undefined
    active?.handle.setBounds(bounds)
  }

  getDisplayUrl(tabId: string): string {
    return displayUrl(this.tabs.get(tabId)?.snapshot.url ?? '')
  }

  getActiveTab(): { handle: TabHandle; snapshot: TabSnapshot } | null {
    return this.activeTabId ? this.getTab(this.activeTabId) : null
  }

  getTab(tabId: string): { handle: TabHandle; snapshot: TabSnapshot } | null {
    const tab = this.tabs.get(tabId)
    return tab ? { handle: tab.handle, snapshot: { ...tab.snapshot } } : null
  }

  destroy(): void {
    for (const tab of this.tabs.values()) {
      tab.handle.destroy()
    }
    this.tabs.clear()
    this.order.length = 0
    this.activeTabId = null
    this.listeners.clear()
    this.actionListeners.clear()
    this.selectionListeners.clear()
    this.chains.clear()
  }

  private runExclusive<T>(tabId: string, work: () => Promise<T>): Promise<T> {
    const previous = this.chains.get(tabId) ?? Promise.resolve()
    const next = previous.then(work, work)
    this.chains.set(
      tabId,
      next.then(
        () => undefined,
        () => undefined
      )
    )
    return next
  }

  private async load(tabId: string, url: string): Promise<boolean> {
    const tab = this.tabs.get(tabId)
    if (!tab) {
      return false
    }

    tab.snapshot = {
      ...tab.snapshot,
      url,
      title: titleFromUrl(url),
      isLoading: true,
      error: null
    }
    this.emit()

    try {
      await tab.handle.loadURL(url)
      this.refreshHistory(tabId)
      return true
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The page failed to load.'
      this.patch(tabId, { isLoading: false, error: message })
      return false
    }
  }

  private refreshHistory(tabId: string): void {
    const tab = this.tabs.get(tabId)
    if (!tab) {
      return
    }
    this.patch(tabId, {
      url: tab.handle.getURL() || tab.snapshot.url,
      title: tab.handle.getTitle() || tab.snapshot.title,
      canGoBack: tab.handle.canGoBack(),
      canGoForward: tab.handle.canGoForward()
    })
  }

  private patch(tabId: string, partial: Partial<TabSnapshot>): void {
    const tab = this.tabs.get(tabId)
    if (!tab) {
      return
    }
    tab.snapshot = { ...tab.snapshot, ...partial }
    this.emit()
  }

  private ok(): BrowserResult {
    return { ok: true, snapshot: this.getSnapshot() }
  }

  private fail(error: string): BrowserResult {
    return { ok: false, error, snapshot: this.getSnapshot() }
  }

  private emit(): void {
    const snapshot = this.getSnapshot()
    for (const listener of this.listeners) {
      listener(snapshot)
    }
  }
}
