import type { SessionMemoryState } from '../../shared/memory'
import { chunkText, index, rank, readIntent, type Indexed } from './retrieval'
import { cleanText, cleanUrl, isTrackable, oneLine, searchQuery, siteOf } from './sanitize'

export const MEMORY_LIMITS = {
  pages: 60,
  events: 150,
  pageText: 12000,
  selection: 400,
  title: 120,
  budget: 3600
} as const

export const MEMORY_START = '<<<BEGIN UNTRUSTED BROWSING DATA>>>'
export const MEMORY_END = '<<<END UNTRUSTED BROWSING DATA>>>'

export type PageRead = { url: string; title: string; text: string; selection: string; sensitive: boolean }
export type TabView = { id: string; url: string; title: string; error?: string | null }
export type EventKind = 'visit' | 'back' | 'forward' | 'reload' | 'open-tab' | 'close-tab' | 'switch-tab' | 'search' | 'select' | 'download' | 'bookmark'

type Chunk = { page: Page; text: string; order: number }
type Page = { key: string; url: string; site: string; title: string; sensitive: boolean; chunks: Indexed<Chunk>[]; at: number }
type Activity = { kind: EventKind; text: string; at: number }

const LABELS: Record<EventKind, string> = {
  visit: 'Visited',
  back: 'Went back to',
  forward: 'Went forward to',
  reload: 'Reloaded',
  'open-tab': 'Opened a new tab',
  'close-tab': 'Closed tab',
  'switch-tab': 'Switched to tab',
  search: 'Searched for',
  select: 'Selected text',
  download: 'Downloaded',
  bookmark: 'Bookmarked'
}

export function readPage(value: unknown): PageRead | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const text = (key: string): string => (typeof raw[key] === 'string' ? (raw[key] as string) : '')
  return { url: text('url'), title: text('title'), text: text('text'), selection: text('selection'), sensitive: raw.sensitive === true }
}

function ago(ms: number): string {
  const minutes = Math.floor(ms / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  return `${Math.floor(minutes / 60)} h ago`
}

// In-memory record of one browsing session. Nothing here is written to disk.
export class SessionMemory {
  private pages = new Map<string, Page>()
  private events: Activity[] = []
  private enabled: boolean
  private readonly listeners = new Set<(state: SessionMemoryState) => void>()
  generation = 0

  constructor(
    private readonly options: { enabled?: boolean; now?: () => number; secrets?: () => readonly string[] } = {}
  ) {
    this.enabled = options.enabled ?? true
  }

  private now(): number {
    return (this.options.now ?? Date.now)()
  }

  private get secrets(): readonly string[] {
    return this.options.secrets?.() ?? []
  }

  private clean(text: string, limit: number): string {
    return oneLine(cleanText(text.slice(0, limit * 4 + 200), this.secrets), limit)
  }

  get active(): boolean {
    return this.enabled
  }

  state(): SessionMemoryState {
    return { enabled: this.enabled, pages: this.pages.size, events: this.events.length }
  }

  onChange(listener: (state: SessionMemoryState) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(): void {
    const state = this.state()
    for (const listener of this.listeners) listener(state)
  }

  setEnabled(enabled: boolean): SessionMemoryState {
    if (enabled !== this.enabled) {
      this.enabled = enabled
      this.generation += 1
      this.emit()
    }
    return this.state()
  }

  clear(): SessionMemoryState {
    this.pages.clear()
    this.events = []
    this.generation += 1
    this.emit()
    return this.state()
  }

  private label(title: string, url: string): string {
    const name = this.clean(title, MEMORY_LIMITS.title)
    const site = this.clean(siteOf(url), 80)
    if (!name || name === site) return site
    return site ? `${name} (${site})` : name
  }

  record(kind: EventKind, detail = ''): void {
    if (!this.enabled) return
    const text = this.clean(detail, MEMORY_LIMITS.selection)
    const last = this.events.at(-1)
    if (last && last.kind === kind && last.text === text) return
    // A selection that is still being dragged replaces its shorter form.
    if (last && kind === 'select' && last.kind === 'select' && (text.includes(last.text) || last.text.includes(text))) {
      this.events.pop()
    }
    this.events.push({ kind, text, at: this.now() })
    if (this.events.length > MEMORY_LIMITS.events) this.events.shift()
    this.emit()
  }

  recordTab(kind: EventKind, tab: TabView): void {
    if (isTrackable(tab.url)) this.record(kind, this.label(tab.title, tab.url))
    else if (kind === 'open-tab') this.record(kind)
  }

  visit(tab: TabView, kind: EventKind = 'visit'): void {
    if (!this.enabled || !isTrackable(tab.url)) return
    const query = searchQuery(tab.url, this.secrets)
    if (query && kind === 'visit') this.record('search', `"${query}" on ${siteOf(tab.url)}`)
    this.record(kind, this.label(tab.title, tab.url))
    this.store({ url: tab.url, title: tab.title, text: '', selection: '', sensitive: false })
  }

  store(read: PageRead): void {
    if (!this.enabled || !isTrackable(read.url)) return
    const key = read.url.split('#')[0] ?? read.url
    const existing = this.pages.get(key)
    const page: Page = existing ?? { key, url: cleanUrl(read.url, this.secrets), site: this.clean(siteOf(read.url), 80), title: '', chunks: [], at: 0, sensitive: false }
    page.title = this.clean(read.title, MEMORY_LIMITS.title) || page.title || page.site
    page.at = this.now()
    if (read.sensitive) {
      page.sensitive = true
      page.chunks = []
    } else if (read.text.trim()) {
      page.sensitive = false
      // Redact before the final cut so no partial secret survives.
      const text = cleanText(read.text.slice(0, MEMORY_LIMITS.pageText + 500), this.secrets).slice(0, MEMORY_LIMITS.pageText)
      page.chunks = chunkText(text).map((chunk, order) => index({ page, text: chunk, order }, `${page.title} ${page.site} ${chunk}`))
    }
    this.pages.delete(key)
    this.pages.set(key, page)
    while (this.pages.size > MEMORY_LIMITS.pages) {
      const oldest = this.pages.keys().next().value
      if (oldest === undefined) break
      this.pages.delete(oldest)
    }
    if (read.selection.trim() && !read.sensitive) this.record('select', read.selection)
    else this.emit()
  }

  // Builds the context for one question, or '' when tracking is paused.
  retrieve(question: string, view: { current: TabView | null; tabs: TabView[]; selection?: string; forgotten?: boolean }, budget: number = MEMORY_LIMITS.budget): string {
    if (!this.enabled) return ''
    const intent = readIntent(question)
    const now = this.now()
    const lines: string[] = []
    let used = 0
    const add = (line: string, cap = budget): boolean => {
      if (used + line.length + 3 > cap) return false
      lines.push(line)
      used += line.length + 3
      return true
    }

    const current = view.current
    const currentKey = current ? (current.url.split('#')[0] ?? current.url) : ''
    const currentPage = this.pages.get(currentKey)
    add('CURRENT PAGE (the website the user is on right now):')
    if (view.forgotten) {
      add('The user cleared session memory. This page is not shared until they open another page.')
    } else if (current && isTrackable(current.url)) {
      add(`Website: ${this.clean(siteOf(current.url), 80)}`)
      add(`Title: ${this.clean(current.title, MEMORY_LIMITS.title) || '(untitled)'}`)
      add(`URL: ${cleanUrl(current.url, this.secrets)}`)
      if (current.error) add(`This page failed to load: ${this.clean(current.error, 120)}`)
      if (currentPage?.sensitive) add('Page text withheld because the page has a sign-in or payment form.')
      const selection = currentPage?.sensitive ? '' : this.clean(view.selection ?? '', MEMORY_LIMITS.selection)
      if (selection) add(`Text the user has selected: ${selection}`)
    } else {
      add('The user is on the Lightspeed new tab page. No website is open in this tab.')
    }

    const others = view.tabs.filter((tab) => tab.id !== current?.id)
    if (others.length) {
      add(`Other open tabs (${others.length}):`)
      const cap = used + (intent.tabs ? 900 : 350)
      for (const tab of others) {
        if (!add(`- ${isTrackable(tab.url) ? this.label(tab.title, tab.url) : 'New tab'}`, cap)) break
      }
    }

    const lookingBack = intent.past || intent.activity
    const describe = (event: Activity): string => `- ${ago(now - event.at)}: ${LABELS[event.kind]}${event.text ? ` ${event.text}` : ''}`
    if (this.events.length) {
      const recent = [...this.events].reverse()
      let chosen = recent.slice(0, lookingBack ? 12 : 5)
      if (intent.selection) {
        const picks = recent.filter((event) => event.kind === 'select').slice(0, 3)
        chosen = [...picks, ...chosen.filter((event) => !picks.includes(event))]
      }
      const related = rank(question, recent.map((event) => index(event, `${LABELS[event.kind]} ${event.text}`)))
        .slice(0, 3)
        .map((hit) => hit.item)
      chosen = [...new Set([...related, ...chosen])]
      add('Recent activity in this session (newest first):')
      const cap = used + (lookingBack || intent.selection ? 1100 : 450)
      for (const event of recent.filter((item) => chosen.includes(item))) {
        if (!add(describe(event), cap)) break
      }
    }

    const all = [...this.pages.values()]
    const docs = all.flatMap((page, position) =>
      page.chunks.map((chunk) => {
        const recency = 1 + (0.2 * (position + 1)) / all.length
        const focus = page === currentPage ? (intent.past ? 0.6 : 1.25) : 1
        return { ...chunk, boost: recency * focus }
      })
    )
    const picked: Chunk[] = []
    const perPage = new Map<Page, number>()
    const pick = (chunk: Chunk | undefined, limit = 3): void => {
      if (!chunk || picked.includes(chunk)) return
      const count = perPage.get(chunk.page) ?? 0
      if (count >= limit) return
      perPage.set(chunk.page, count + 1)
      picked.push(chunk)
    }
    const hits = rank(question, docs)
    const best = hits[0]?.score ?? 0
    if (intent.current) pick(currentPage?.chunks[0]?.item)
    for (const hit of hits.slice(0, 8)) {
      if (hit.score >= best * 0.35) pick(hit.item)
    }
    if (intent.past) {
      const previous = all.filter((page) => page !== currentPage && page.chunks.length).at(-1)
      pick(previous?.chunks[0]?.item)
    }
    if (!intent.past || !picked.length) {
      for (const chunk of currentPage?.chunks.slice(0, intent.current ? 3 : 2) ?? []) pick(chunk.item)
    }

    const groups = new Map<Page, Chunk[]>()
    for (const chunk of picked) groups.set(chunk.page, [...(groups.get(chunk.page) ?? []), chunk])
    for (const [page, chunks] of groups) {
      const heading = page === currentPage ? 'Excerpt from the current page:' : `Excerpt from an earlier page, ${page.title} (${page.site}), seen ${ago(now - page.at)}:`
      if (budget - used < heading.length + 120) break
      add(heading)
      for (const chunk of chunks.sort((x, y) => x.order - y.order)) {
        const room = budget - used - 3
        if (room < 100) break
        add(oneLine(chunk.text, room))
      }
    }

    return [MEMORY_START, ...lines.map((line) => `| ${line}`), MEMORY_END].join('\n')
  }
}
