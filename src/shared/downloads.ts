export const DOWNLOAD_LIMIT = 200

export type DownloadState = 'progressing' | 'completed' | 'cancelled' | 'interrupted'

export type DownloadEntry = {
  id: string
  filename: string
  url: string
  savePath: string
  receivedBytes: number
  totalBytes: number
  state: DownloadState
  startedAt: number
  finishedAt: number | null
}

export type DownloadSnapshot = {
  downloads: DownloadEntry[]
}

export type DownloadActionResult = {
  ok: boolean
  error?: string
  declined?: boolean
  snapshot: DownloadSnapshot
}

export function sanitizeDownloadFilename(name: string): string {
  const base = name.replace(/[/\\?%*:|"<>]/g, '_').replace(/^\.+/, '').trim()
  return base || 'download'
}

export function downloadProgressLabel(entry: DownloadEntry): string {
  if (entry.state === 'progressing') {
    if (entry.totalBytes > 0) {
      const percent = Math.min(100, Math.round((entry.receivedBytes / entry.totalBytes) * 100))
      return `Downloading ${entry.filename} ${percent}%`
    }
    return `Downloading ${entry.filename}`
  }
  if (entry.state === 'completed') {
    return `Saved ${entry.filename}`
  }
  if (entry.state === 'cancelled') {
    return `Cancelled ${entry.filename}`
  }
  return `Interrupted ${entry.filename}`
}

export function isFinishedDownload(state: DownloadState): boolean {
  return state !== 'progressing'
}
