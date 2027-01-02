import type { BrowserSnapshot, TabSnapshot } from '../../shared/browser'
import type { TabManager } from '../browser/tab-manager'
import { readPage, type EventKind, type SessionMemory } from './memory'
import { isTrackable } from './sanitize'

type Seen = { url: string; title: string; loading: boolean; action: EventKind | null }

const withoutHash = (url: string): string => url.split('#')[0] ?? url

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms)
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      () => {
        clearTimeout(timer)
        resolve(null)
      }
    )
  })
}

// Turns tab changes into session memory.
export class SessionTracker {
  private seen = new Map<string, Seen>()
  private activeId: string | null = null
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private started = false
  private cleared = new Map<string, string>()

  constructor(
    private readonly manager: TabManager,
    readonly memory: SessionMemory,
    private readonly options: { settleMs?: number; readTimeoutMs?: number } = {}
  ) {
    manager.onChange((snapshot) => this.observe(snapshot))
    manager.onAction((tabId, action) => {
      const seen = this.seen.get(tabId)
      if (seen) seen.action = action
    })
    manager.onSelection((tabId) => void this.captureSelection(tabId))
  }

  observe(snapshot: BrowserSnapshot): void {
    const open = new Set(snapshot.tabs.map((tab) => tab.id))
    let closed = false
    for (const [id, seen] of this.seen) {
      if (!open.has(id)) {
        this.memory.recordTab('close-tab', { id, url: seen.url, title: seen.title })
        this.seen.delete(id)
        this.cleared.delete(id)
        clearTimeout(this.timers.get(id))
        this.timers.delete(id)
        closed = true
      }
    }
    let opened = false
    for (const tab of snapshot.tabs) {
      let seen = this.seen.get(tab.id)
      if (!seen) {
        seen = { url: '', title: '', loading: false, action: null }
        this.seen.set(tab.id, seen)
        if (this.started) {
          this.memory.record('open-tab')
          opened = true
        }
      }
      if (tab.isLoading) {
        seen.loading = true
        continue
      }
      const moved = withoutHash(tab.url) !== withoutHash(seen.url)
      const settled = seen.loading
      seen.loading = false
      if (!tab.error) seen.title = tab.title
      if (tab.error || (!moved && !settled)) continue
      seen.url = tab.url
      if (moved) this.cleared.delete(tab.id)
      if (!isTrackable(tab.url)) {
        seen.action = null
        continue
      }
      if (moved || seen.action) {
        this.memory.visit(tab, seen.action ?? 'visit')
        seen.action = null
      }
      this.schedule(tab)
    }
    if (snapshot.activeTabId !== this.activeId) {
      const tab = snapshot.tabs.find((item) => item.id === snapshot.activeTabId)
      if (tab && this.activeId && !opened && !closed) this.memory.recordTab('switch-tab', tab)
      this.activeId = snapshot.activeTabId
    }
    this.started = true
  }

  // Forgets everything. Pages already open stay out until the tab navigates.
  clear(): void {
    this.dispose()
    this.memory.clear()
    for (const tab of this.manager.getSnapshot().tabs) this.cleared.set(tab.id, withoutHash(tab.url))
  }

  private forgotten(tab: TabSnapshot): boolean {
    return this.cleared.get(tab.id) === withoutHash(tab.url)
  }

  private schedule(tab: TabSnapshot): void {
    if (!this.memory.active || this.forgotten(tab)) return
    clearTimeout(this.timers.get(tab.id))
    const timer = setTimeout(() => {
      this.timers.delete(tab.id)
      void this.capture(tab.id, this.options.readTimeoutMs ?? 10000)
    }, this.options.settleMs ?? 600)
    this.timers.set(tab.id, timer)
  }

  async capture(tabId: string, timeoutMs = this.options.readTimeoutMs ?? 3000): Promise<string> {
    const tab = this.manager.getTab(tabId)
    if (!this.memory.active || !tab || !isTrackable(tab.snapshot.url) || tab.snapshot.error || this.forgotten(tab.snapshot)) return ''
    const generation = this.memory.generation
    const read = readPage(await withTimeout(tab.handle.readMemory?.() ?? Promise.resolve(null), timeoutMs))
    if (!read || generation !== this.memory.generation) return ''
    if (withoutHash(read.url) !== withoutHash(tab.snapshot.url)) return ''
    this.memory.store({ ...read, title: read.title || tab.snapshot.title })
    return read.sensitive ? '' : read.selection
  }

  async captureSelection(tabId: string): Promise<void> {
    const tab = this.manager.getTab(tabId)
    if (!this.memory.active || !tab || !isTrackable(tab.snapshot.url) || this.forgotten(tab.snapshot)) return
    const generation = this.memory.generation
    const read = readPage(await withTimeout(tab.handle.readSelection?.() ?? Promise.resolve(null), this.options.readTimeoutMs ?? 1500))
    if (read && generation === this.memory.generation && read.selection.trim().length > 2) {
      this.memory.record('select', read.selection)
    }
  }

  // Reads the visible page fresh, then retrieves what fits the question.
  async contextFor(question: string): Promise<string> {
    if (!this.memory.active) return ''
    const active = this.manager.getActiveTab()
    const selection = active && !active.snapshot.isLoading ? await this.capture(active.snapshot.id) : ''
    const snapshot = this.manager.getSnapshot()
    const current = snapshot.tabs.find((tab) => tab.id === snapshot.activeTabId) ?? null
    return this.memory.retrieve(question, {
      current,
      forgotten: current ? this.forgotten(current) : false,
      tabs: snapshot.tabs.filter((tab) => !this.forgotten(tab)),
      selection
    })
  }

  dispose(): void {
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
  }
}
