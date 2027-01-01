import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DownloadManager } from '../src/main/downloads/manager'
import { isInsideDirectory, uniqueDownloadPath } from '../src/main/downloads/paths'
import { DownloadStore } from '../src/main/downloads/store'
import {
  downloadProgressLabel,
  sanitizeDownloadFilename
} from '../src/shared/downloads'
import { redactLibraryText } from '../src/shared/library'

function openStore(): { directory: string; store: DownloadStore } {
  const directory = mkdtempSync(join(tmpdir(), 'lightspeed-downloads-'))
  return { directory, store: new DownloadStore(directory) }
}

describe('download filenames and paths', () => {
  it('sanitizes names and keeps saves inside the download folder', () => {
    expect(sanitizeDownloadFilename('../secret?.txt')).toBe('_secret_.txt')
    const directory = mkdtempSync(join(tmpdir(), 'lightspeed-download-dir-'))
    const taken = new Set([join(directory, 'report.txt')])
    const path = uniqueDownloadPath(directory, 'report.txt', (candidate) => taken.has(candidate))
    expect(path).toBe(join(directory, 'report (1).txt'))
    expect(isInsideDirectory(directory, path)).toBe(true)
    expect(isInsideDirectory(directory, join(directory, '..', 'outside.txt'))).toBe(false)
  })
})

describe('download store', () => {
  it('starts empty', () => {
    const { store } = openStore()
    expect(store.getSnapshot()).toEqual({ downloads: [] })
  })

  it('persists downloads and marks unfinished items interrupted after reload', () => {
    const { directory, store } = openStore()
    store.upsert({
      id: 'dl-1',
      filename: 'report.txt',
      url: 'https://example.com/report.txt',
      savePath: join(directory, 'report.txt'),
      receivedBytes: 12,
      totalBytes: 40,
      state: 'progressing',
      startedAt: 1_700_000_000_000,
      finishedAt: null
    })

    const reloaded = new DownloadStore(directory)
    expect(reloaded.getSnapshot().downloads[0]?.state).toBe('interrupted')
    expect(JSON.parse(readFileSync(join(directory, 'downloads.json'), 'utf8')).entries[0].state).toBe('interrupted')
  })

  it('clears finished downloads from the list', () => {
    const { store, directory } = openStore()
    const filePath = join(directory, 'kept.txt')
    writeFileSync(filePath, 'keep me')
    store.upsert({
      id: 'dl-live',
      filename: 'live.bin',
      url: 'https://example.com/live.bin',
      savePath: join(directory, 'live.bin'),
      receivedBytes: 1,
      totalBytes: 8,
      state: 'progressing',
      startedAt: 1,
      finishedAt: null
    })
    store.upsert({
      id: 'dl-done',
      filename: 'kept.txt',
      url: 'https://example.com/kept.txt',
      savePath: filePath,
      receivedBytes: 7,
      totalBytes: 7,
      state: 'completed',
      startedAt: 1,
      finishedAt: 2
    })

    expect(store.clearFinished().downloads).toHaveLength(1)
    expect(store.find('dl-live')?.state).toBe('progressing')
    expect(readFileSync(filePath, 'utf8')).toBe('keep me')
  })
})

describe('download manager', () => {
  it('tracks progress, cancel, and completion', () => {
    const { store } = openStore()
    let cancelled = false
    const manager = new DownloadManager(store, () => 50, () => 'dl-1')
    manager.begin({
      filename: 'report.txt',
      url: 'https://example.com/report.txt?token=super-secret',
      savePath: 'C:\\Downloads\\report.txt',
      totalBytes: 100,
      cancel: () => {
        cancelled = true
      }
    })
    manager.update('dl-1', 40, 100)
    expect(store.find('dl-1')?.receivedBytes).toBe(40)
    expect(downloadProgressLabel(store.find('dl-1')!)).toBe('Downloading report.txt 40%')

    manager.cancel('dl-1')
    expect(cancelled).toBe(true)
    expect(store.find('dl-1')?.state).toBe('cancelled')
    manager.finish('dl-1', 'completed')
    expect(store.find('dl-1')?.state).toBe('cancelled')
  })

  it('redacts secret query values in download URLs', () => {
    expect(redactLibraryText('https://example.com/file.txt?token=super-secret')).toBe(
      'https://example.com/file.txt?token=[redacted]'
    )
  })
})
