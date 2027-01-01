export const HISTORY_LIMIT = 500

export type HistoryEntry = {
  id: string
  title: string
  url: string
  visitedAt: number
}

export type BookmarkEntry = {
  id: string
  title: string
  url: string
  createdAt: number
}

export type LibrarySnapshot = {
  history: HistoryEntry[]
  bookmarks: BookmarkEntry[]
}

export type LibraryResult = {
  ok: boolean
  error?: string
  snapshot: LibrarySnapshot
}

export function shouldRecordVisit(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export function redactLibraryText(text: string): string {
  return text
    .replace(/([?&](?:password|passwd|token|api[_-]?key|secret)=)[^&]+/gi, '$1[redacted]')
    .replace(/\b(?:sk|rk|api)[-_][a-z0-9-]{8,}\b/gi, '[redacted]')
}

export function matchesLibraryQuery(query: string, title: string, url: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) {
    return true
  }
  return title.toLowerCase().includes(needle) || url.toLowerCase().includes(needle)
}
