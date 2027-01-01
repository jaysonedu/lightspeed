import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  DOWNLOAD_LIMIT,
  isFinishedDownload,
  type DownloadEntry,
  type DownloadSnapshot,
  type DownloadState
} from '../../shared/downloads'

const STATES = new Set<DownloadState>(['progressing', 'completed', 'cancelled', 'interrupted'])

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function readEntry(value: unknown): DownloadEntry | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const entry = value as Record<string, unknown>
  const id = asString(entry.id)
  const filename = asString(entry.filename)
  const savePath = asString(entry.savePath)
  const state = asString(entry.state) as DownloadState
  if (!id || !filename || !savePath || !STATES.has(state)) {
    return null
  }
  return {
    id,
    filename,
    url: asString(entry.url),
    savePath,
    receivedBytes: asNumber(entry.receivedBytes),
    totalBytes: asNumber(entry.totalBytes),
    state: state === 'progressing' ? 'interrupted' : state,
    startedAt: asNumber(entry.startedAt),
    finishedAt:
      typeof entry.finishedAt === 'number'
        ? entry.finishedAt
        : state === 'progressing'
          ? asNumber(entry.startedAt) || null
          : null
  }
}

export class DownloadStore {
  private downloads: DownloadEntry[] = []

  constructor(private readonly directory: string) {
    this.downloads = this.read()
  }

  getSnapshot(): DownloadSnapshot {
    return { downloads: this.downloads.map((entry) => ({ ...entry })) }
  }

  upsert(entry: DownloadEntry): DownloadSnapshot {
    const next = { ...entry }
    const index = this.downloads.findIndex((item) => item.id === entry.id)
    if (index >= 0) {
      this.downloads[index] = next
    } else {
      this.downloads = [next, ...this.downloads].slice(0, DOWNLOAD_LIMIT)
    }
    this.write()
    return this.getSnapshot()
  }

  find(id: string): DownloadEntry | null {
    const entry = this.downloads.find((item) => item.id === id)
    return entry ? { ...entry } : null
  }

  clearFinished(): DownloadSnapshot {
    this.downloads = this.downloads.filter((entry) => !isFinishedDownload(entry.state))
    this.write()
    return this.getSnapshot()
  }

  private path(): string {
    return join(this.directory, 'downloads.json')
  }

  private read(): DownloadEntry[] {
    try {
      const parsed = JSON.parse(readFileSync(this.path(), 'utf8')) as { entries?: unknown }
      const entries = Array.isArray(parsed.entries) ? parsed.entries : []
      const downloads = entries.map(readEntry).filter((entry): entry is DownloadEntry => entry !== null).slice(0, DOWNLOAD_LIMIT)
      const interrupted = entries.some(
        (value) => value && typeof value === 'object' && (value as { state?: unknown }).state === 'progressing'
      )
      if (interrupted) {
        this.downloads = downloads
        this.write()
      }
      return downloads
    } catch {
      return []
    }
  }

  private write(): void {
    const path = this.path()
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, `${JSON.stringify({ entries: this.downloads }, null, 2)}\n`, 'utf8')
  }
}
