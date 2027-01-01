import {
  downloadProgressLabel,
  isFinishedDownload,
  type DownloadEntry,
  type DownloadSnapshot
} from '../../shared/downloads'
import { redactLibraryText } from '../../shared/library'

export type DownloadElements = {
  panel: HTMLElement
  clear: HTMLButtonElement
  close: HTMLButtonElement
  empty: HTMLElement
  list: HTMLElement
  open: HTMLButtonElement
  status: HTMLElement
  pageSurface: HTMLElement
}

function requireElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id)
  if (!element) {
    throw new Error(`Missing downloads element #${id}`)
  }
  return element as T
}

export function getDownloadElements(): DownloadElements {
  const pageSurface = document.querySelector('[data-region="page-surface"]')
  if (!(pageSurface instanceof HTMLElement)) {
    throw new Error('Missing page surface')
  }
  return {
    panel: requireElement('downloads-panel'),
    clear: requireElement('downloads-clear'),
    close: requireElement('downloads-close'),
    empty: requireElement('downloads-empty'),
    list: requireElement('downloads-list'),
    open: requireElement('open-downloads'),
    status: requireElement('status-download'),
    pageSurface
  }
}

function formatBytes(value: number): string {
  if (value < 1024) {
    return `${value} B`
  }
  if (value < 1024 * 1024) {
    return `${(value / 1024).toFixed(1)} KB`
  }
  return `${(value / (1024 * 1024)).toFixed(1)} MB`
}

function progressText(entry: DownloadEntry): string {
  if (entry.state === 'progressing') {
    if (entry.totalBytes > 0) {
      const percent = Math.min(100, Math.round((entry.receivedBytes / entry.totalBytes) * 100))
      return `${formatBytes(entry.receivedBytes)} of ${formatBytes(entry.totalBytes)} · ${percent}%`
    }
    return `${formatBytes(entry.receivedBytes)} received`
  }
  if (entry.state === 'completed') {
    return `Saved · ${formatBytes(entry.receivedBytes || entry.totalBytes)}`
  }
  if (entry.state === 'cancelled') {
    return 'Cancelled'
  }
  return 'Interrupted'
}

function renderEntry(list: HTMLElement, entry: DownloadEntry): void {
  const row = document.createElement('article')
  row.className = 'download-item'
  row.dataset.downloadId = entry.id
  row.dataset.downloadState = entry.state
  row.dataset.ask = 'download-item'
  row.dataset.askLabel = 'Download'

  const details = document.createElement('div')
  details.className = 'download-details'
  const name = document.createElement('strong')
  name.textContent = entry.filename
  const url = document.createElement('span')
  url.className = 'download-url'
  url.textContent = redactLibraryText(entry.url)
  const progress = document.createElement('span')
  progress.className = 'download-progress'
  progress.dataset.downloadProgress = entry.id
  progress.textContent = progressText(entry)

  if (entry.state === 'progressing' && entry.totalBytes > 0) {
    const bar = document.createElement('span')
    bar.className = 'download-bar'
    bar.setAttribute('role', 'progressbar')
    bar.setAttribute('aria-valuemin', '0')
    bar.setAttribute('aria-valuemax', '100')
    const percent = Math.min(100, Math.round((entry.receivedBytes / entry.totalBytes) * 100))
    bar.setAttribute('aria-valuenow', String(percent))
    const fill = document.createElement('span')
    fill.className = 'download-bar-fill'
    fill.style.width = `${percent}%`
    bar.append(fill)
    details.append(name, url, progress, bar)
  } else {
    details.append(name, url, progress)
  }

  const actions = document.createElement('div')
  actions.className = 'download-actions'

  if (entry.state === 'progressing') {
    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.className = 'text-button'
    cancel.dataset.cancelDownload = entry.id
    cancel.dataset.ask = 'download-cancel'
    cancel.dataset.askLabel = `Cancel ${entry.filename}`
    cancel.textContent = 'Cancel'
    actions.append(cancel)
  } else if (entry.state === 'completed') {
    const open = document.createElement('button')
    open.type = 'button'
    open.className = 'text-button'
    open.dataset.openDownload = entry.id
    open.dataset.ask = 'download-open'
    open.dataset.askLabel = `Open ${entry.filename}`
    open.textContent = 'Open'
    actions.append(open)
  }

  if (entry.state !== 'progressing') {
    const show = document.createElement('button')
    show.type = 'button'
    show.className = 'text-button'
    show.dataset.showDownload = entry.id
    show.dataset.ask = 'download-show'
    show.dataset.askLabel = `Show ${entry.filename} in folder`
    show.textContent = 'Show in folder'
    actions.append(show)
  }

  row.append(details, actions)
  list.append(row)
}

export function renderDownloads(elements: DownloadElements, snapshot: DownloadSnapshot): void {
  elements.panel.hidden = false
  elements.pageSurface.hidden = true
  elements.list.replaceChildren()
  const finished = snapshot.downloads.some((entry) => isFinishedDownload(entry.state))
  elements.clear.disabled = !finished

  if (snapshot.downloads.length === 0) {
    elements.empty.hidden = false
    elements.empty.textContent = 'No downloads yet.'
    return
  }

  elements.empty.hidden = true
  for (const entry of snapshot.downloads) {
    renderEntry(elements.list, entry)
  }
}

export function hideDownloads(elements: DownloadElements): void {
  elements.panel.hidden = true
  elements.pageSurface.hidden = false
}

export function renderDownloadStatus(elements: DownloadElements, snapshot: DownloadSnapshot): void {
  const active = snapshot.downloads.find((entry) => entry.state === 'progressing')
  const latest = active ?? snapshot.downloads[0]
  if (!latest) {
    elements.status.hidden = true
    elements.status.textContent = ''
    return
  }
  elements.status.hidden = false
  elements.status.textContent = downloadProgressLabel(latest)
}
