import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LibraryStore } from '../src/main/library/store'
import { VisitRecorder } from '../src/main/library/visits'
import { redactLibraryText, shouldRecordVisit } from '../src/shared/library'

function openStore(): { directory: string; store: LibraryStore } {
  const directory = mkdtempSync(join(tmpdir(), 'lightspeed-library-'))
  return { directory, store: new LibraryStore(directory, () => 1_700_000_000_000, () => 'entry-1') }
}

describe('library store', () => {
  it('starts empty and ignores the new tab page', () => {
    const { store } = openStore()
    expect(store.getSnapshot()).toEqual({ history: [], bookmarks: [] })
    expect(store.recordVisit('New Tab', 'lightspeed://newtab')).toBeNull()
    expect(shouldRecordVisit('lightspeed://newtab')).toBe(false)
  })

  it('records visits, searches them, and clears history', () => {
    const { directory, store } = openStore()
    store.recordVisit('Context Page', 'https://example.com/context')
    store.recordVisit('Second Page', 'https://example.com/second')

    expect(store.searchHistory('context')).toHaveLength(1)
    expect(store.searchHistory('missing')).toEqual([])
    expect(store.getSnapshot().history).toHaveLength(2)

    store.clearHistory()
    expect(store.getSnapshot().history).toEqual([])
    expect(JSON.parse(readFileSync(join(directory, 'history.json'), 'utf8'))).toEqual({ entries: [] })
  })

  it('saves, lists, and removes bookmarks', () => {
    const { store } = openStore()
    const saved = store.addBookmark('Context Page', 'https://example.com/context')
    expect(store.searchBookmarks('context')[0]?.id).toBe(saved.id)
    store.removeBookmark(saved.id)
    expect(store.getSnapshot().bookmarks).toEqual([])
  })

  it('refuses to bookmark the home page', () => {
    const { store } = openStore()
    expect(() => store.addBookmark('New Tab', 'lightspeed://newtab')).toThrow(/http and https/)
  })

  it('reloads saved history from disk', () => {
    const { directory, store } = openStore()
    store.recordVisit('Context Page', 'https://example.com/context')
    const reloaded = new LibraryStore(directory)
    expect(reloaded.getSnapshot().history[0]?.title).toBe('Context Page')
  })

  it('redacts secret query values in library text', () => {
    expect(redactLibraryText('https://example.com/?token=super-secret')).toBe('https://example.com/?token=[redacted]')
  })
})

describe('visit recorder', () => {
  it('records a finished page load and updates the title', () => {
    const { store } = openStore()
    const recorder = new VisitRecorder(store)
    recorder.observe({
      activeTabId: 'tab-1',
      tabs: [
        {
          id: 'tab-1',
          url: 'https://example.com/',
          title: 'example.com',
          isLoading: true,
          canGoBack: false,
          canGoForward: false,
          error: null
        }
      ]
    })
    recorder.observe({
      activeTabId: 'tab-1',
      tabs: [
        {
          id: 'tab-1',
          url: 'https://example.com/',
          title: 'example.com',
          isLoading: false,
          canGoBack: false,
          canGoForward: false,
          error: null
        }
      ]
    })
    recorder.observe({
      activeTabId: 'tab-1',
      tabs: [
        {
          id: 'tab-1',
          url: 'https://example.com/',
          title: 'Context Page',
          isLoading: false,
          canGoBack: false,
          canGoForward: false,
          error: null
        }
      ]
    })

    expect(store.getSnapshot().history).toHaveLength(1)
    expect(store.getSnapshot().history[0]?.title).toBe('Context Page')
  })
})
