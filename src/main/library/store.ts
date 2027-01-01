import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  HISTORY_LIMIT,
  matchesLibraryQuery,
  shouldRecordVisit,
  type BookmarkEntry,
  type HistoryEntry,
  type LibrarySnapshot
} from '../../shared/library'

type StoredHistory = {
  entries: HistoryEntry[]
}

type StoredBookmarks = {
  entries: BookmarkEntry[]
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asTime(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function readHistoryEntry(value: unknown): HistoryEntry | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const entry = value as Record<string, unknown>
  const url = asString(entry.url)
  const id = asString(entry.id)
  if (!id || !shouldRecordVisit(url)) {
    return null
  }
  return {
    id,
    title: asString(entry.title) || url,
    url,
    visitedAt: asTime(entry.visitedAt)
  }
}

function readBookmarkEntry(value: unknown): BookmarkEntry | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const entry = value as Record<string, unknown>
  const url = asString(entry.url)
  const id = asString(entry.id)
  if (!id || !shouldRecordVisit(url)) {
    return null
  }
  return {
    id,
    title: asString(entry.title) || url,
    url,
    createdAt: asTime(entry.createdAt)
  }
}

export class LibraryStore {
  private history: HistoryEntry[] = []
  private bookmarks: BookmarkEntry[] = []

  constructor(
    private readonly directory: string,
    private readonly now: () => number = Date.now,
    private readonly createId: () => string = randomUUID
  ) {
    this.history = this.readHistory()
    this.bookmarks = this.readBookmarks()
  }

  getSnapshot(): LibrarySnapshot {
    return {
      history: this.history.map((entry) => ({ ...entry })),
      bookmarks: this.bookmarks.map((entry) => ({ ...entry }))
    }
  }

  searchHistory(query: string): HistoryEntry[] {
    return this.history.filter((entry) => matchesLibraryQuery(query, entry.title, entry.url)).map((entry) => ({ ...entry }))
  }

  searchBookmarks(query: string): BookmarkEntry[] {
    return this.bookmarks
      .filter((entry) => matchesLibraryQuery(query, entry.title, entry.url))
      .map((entry) => ({ ...entry }))
  }

  recordVisit(title: string, url: string): HistoryEntry | null {
    if (!shouldRecordVisit(url)) {
      return null
    }
    const entry: HistoryEntry = {
      id: this.createId(),
      title: title.trim() || url,
      url,
      visitedAt: this.now()
    }
    this.history = [entry, ...this.history].slice(0, HISTORY_LIMIT)
    this.writeHistory()
    return { ...entry }
  }

  updateLatestTitle(url: string, title: string): void {
    const nextTitle = title.trim()
    if (!nextTitle) {
      return
    }
    const index = this.history.findIndex((entry) => entry.url === url)
    const current = index >= 0 ? this.history[index] : undefined
    if (!current || current.title === nextTitle) {
      return
    }
    this.history[index] = { ...current, title: nextTitle }
    this.writeHistory()
  }

  clearHistory(): LibrarySnapshot {
    this.history = []
    this.writeHistory()
    return this.getSnapshot()
  }

  addBookmark(title: string, url: string): BookmarkEntry {
    if (!shouldRecordVisit(url)) {
      throw new Error('Only http and https pages can be bookmarked.')
    }
    const existing = this.bookmarks.find((entry) => entry.url === url)
    if (existing) {
      return { ...existing }
    }
    const entry: BookmarkEntry = {
      id: this.createId(),
      title: title.trim() || url,
      url,
      createdAt: this.now()
    }
    this.bookmarks = [entry, ...this.bookmarks]
    this.writeBookmarks()
    return { ...entry }
  }

  removeBookmark(id: string): LibrarySnapshot {
    this.bookmarks = this.bookmarks.filter((entry) => entry.id !== id)
    this.writeBookmarks()
    return this.getSnapshot()
  }

  findHistory(id: string): HistoryEntry | null {
    const entry = this.history.find((item) => item.id === id)
    return entry ? { ...entry } : null
  }

  findBookmark(id: string): BookmarkEntry | null {
    const entry = this.bookmarks.find((item) => item.id === id)
    return entry ? { ...entry } : null
  }

  private historyPath(): string {
    return join(this.directory, 'history.json')
  }

  private bookmarksPath(): string {
    return join(this.directory, 'bookmarks.json')
  }

  private readHistory(): HistoryEntry[] {
    try {
      const parsed = JSON.parse(readFileSync(this.historyPath(), 'utf8')) as StoredHistory
      const entries = Array.isArray(parsed.entries) ? parsed.entries : []
      return entries.map(readHistoryEntry).filter((entry): entry is HistoryEntry => entry !== null).slice(0, HISTORY_LIMIT)
    } catch {
      return []
    }
  }

  private readBookmarks(): BookmarkEntry[] {
    try {
      const parsed = JSON.parse(readFileSync(this.bookmarksPath(), 'utf8')) as StoredBookmarks
      const entries = Array.isArray(parsed.entries) ? parsed.entries : []
      return entries.map(readBookmarkEntry).filter((entry): entry is BookmarkEntry => entry !== null)
    } catch {
      return []
    }
  }

  private writeHistory(): void {
    this.write(this.historyPath(), { entries: this.history })
  }

  private writeBookmarks(): void {
    this.write(this.bookmarksPath(), { entries: this.bookmarks })
  }

  private write(path: string, value: StoredHistory | StoredBookmarks): void {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  }
}
