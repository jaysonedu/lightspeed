import { redactLibraryText, type BookmarkEntry, type HistoryEntry, type LibrarySnapshot } from '../../shared/library'

export type LibraryView = 'history' | 'bookmarks'

export type LibraryElements = {
  panel: HTMLElement
  title: HTMLElement
  search: HTMLInputElement
  clear: HTMLButtonElement
  close: HTMLButtonElement
  empty: HTMLElement
  list: HTMLElement
  openHistory: HTMLButtonElement
  openBookmarks: HTMLButtonElement
  bookmarkPage: HTMLButtonElement
  pageSurface: HTMLElement
}

function requireElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id)
  if (!element) {
    throw new Error(`Missing library element #${id}`)
  }
  return element as T
}

export function getLibraryElements(): LibraryElements {
  const pageSurface = document.querySelector('[data-region="page-surface"]')
  if (!(pageSurface instanceof HTMLElement)) {
    throw new Error('Missing page surface')
  }
  return {
    panel: requireElement('library-panel'),
    title: requireElement('library-title'),
    search: requireElement('library-search'),
    clear: requireElement('library-clear'),
    close: requireElement('library-close'),
    empty: requireElement('library-empty'),
    list: requireElement('library-list'),
    openHistory: requireElement('open-history'),
    openBookmarks: requireElement('open-bookmarks'),
    bookmarkPage: requireElement('bookmark-page'),
    pageSurface
  }
}

function formatTime(value: number): string {
  if (!value) {
    return ''
  }
  return new Date(value).toLocaleString()
}

function renderEntry(
  list: HTMLElement,
  kind: LibraryView,
  entry: HistoryEntry | BookmarkEntry,
  time: number
): void {
  const row = document.createElement('article')
  row.className = 'library-item'
  row.dataset.libraryId = entry.id
  row.dataset.libraryKind = kind === 'history' ? 'history' : 'bookmark'
  row.dataset.ask = kind === 'history' ? 'history-item' : 'bookmark-item'
  row.dataset.askLabel = kind === 'history' ? 'History entry' : 'Bookmark'

  const open = document.createElement('button')
  open.type = 'button'
  open.className = 'library-open'
  open.dataset.openLibrary = entry.id
  open.dataset.libraryKind = kind === 'history' ? 'history' : 'bookmark'
  open.dataset.ask = kind === 'history' ? 'history-open' : 'bookmark-open'
  open.dataset.askLabel = entry.title

  const title = document.createElement('strong')
  title.textContent = redactLibraryText(entry.title)
  const url = document.createElement('span')
  url.className = 'library-url'
  url.textContent = redactLibraryText(entry.url)
  const when = document.createElement('span')
  when.className = 'library-time'
  when.textContent = formatTime(time)
  open.append(title, url, when)

  row.append(open)

  if (kind === 'bookmarks') {
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'text-button'
    remove.dataset.removeBookmark = entry.id
    remove.dataset.ask = 'bookmark-remove'
    remove.dataset.askLabel = `Remove ${entry.title}`
    remove.textContent = 'Remove'
    row.append(remove)
  }

  list.append(row)
}

export function renderLibrary(
  elements: LibraryElements,
  view: LibraryView,
  entries: Array<HistoryEntry | BookmarkEntry>,
  query: string
): void {
  elements.panel.hidden = false
  elements.pageSurface.hidden = true
  elements.title.textContent = view === 'history' ? 'History' : 'Bookmarks'
  elements.clear.hidden = view !== 'history'
  elements.search.placeholder = view === 'history' ? 'Search history' : 'Search bookmarks'
  elements.list.replaceChildren()

  if (entries.length === 0) {
    elements.empty.hidden = false
    elements.empty.textContent = query.trim()
      ? 'No matches.'
      : view === 'history'
        ? 'No history yet.'
        : 'No bookmarks yet.'
    return
  }

  elements.empty.hidden = true
  for (const entry of entries) {
    const time = 'visitedAt' in entry ? entry.visitedAt : entry.createdAt
    renderEntry(elements.list, view, entry, time)
  }
}

export function hideLibrary(elements: LibraryElements): void {
  elements.panel.hidden = true
  elements.pageSurface.hidden = false
}

export function renderBookmarkButton(button: HTMLButtonElement, bookmarked: boolean, enabled: boolean): void {
  button.disabled = !enabled
  button.setAttribute('aria-pressed', bookmarked ? 'true' : 'false')
  button.title = bookmarked ? 'Remove bookmark' : 'Bookmark this page'
  button.textContent = bookmarked ? '★' : '☆'
}

export function currentBookmark(snapshot: LibrarySnapshot, url: string): BookmarkEntry | undefined {
  return snapshot.bookmarks.find((entry) => entry.url === url)
}
