import { randomUUID } from 'node:crypto'
import type { DownloadEntry, DownloadState } from '../../shared/downloads'
import type { DownloadStore } from './store'

export type DownloadHandle = {
  cancel: () => void
}

export class DownloadManager {
  private readonly live = new Map<string, DownloadHandle>()

  constructor(
    private readonly store: DownloadStore,
    private readonly now: () => number = Date.now,
    private readonly createId: () => string = randomUUID
  ) {}

  begin(input: {
    filename: string
    url: string
    savePath: string
    totalBytes: number
    cancel: () => void
  }): DownloadEntry {
    const entry: DownloadEntry = {
      id: this.createId(),
      filename: input.filename,
      url: input.url,
      savePath: input.savePath,
      receivedBytes: 0,
      totalBytes: Math.max(0, input.totalBytes),
      state: 'progressing',
      startedAt: this.now(),
      finishedAt: null
    }
    this.live.set(entry.id, { cancel: input.cancel })
    this.store.upsert(entry)
    return { ...entry }
  }

  update(id: string, receivedBytes: number, totalBytes: number): DownloadEntry | null {
    const current = this.store.find(id)
    if (!current || current.state !== 'progressing') {
      return current
    }
    const next = {
      ...current,
      receivedBytes: Math.max(0, receivedBytes),
      totalBytes: Math.max(current.totalBytes, totalBytes)
    }
    this.store.upsert(next)
    return next
  }

  finish(id: string, state: Exclude<DownloadState, 'progressing'>): DownloadEntry | null {
    const current = this.store.find(id)
    this.live.delete(id)
    if (!current || current.state !== 'progressing') {
      return current
    }
    const next = {
      ...current,
      state,
      finishedAt: this.now()
    }
    this.store.upsert(next)
    return next
  }

  cancel(id: string): DownloadEntry | null {
    const current = this.store.find(id)
    if (!current || current.state !== 'progressing') {
      return current
    }
    this.live.get(id)?.cancel()
    return this.finish(id, 'cancelled')
  }
}
