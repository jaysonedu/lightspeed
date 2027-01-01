/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest'
import {
  getDownloadElements,
  hideDownloads,
  renderDownloads,
  renderDownloadStatus
} from '../src/renderer/src/downloads'

function mount(): void {
  document.body.innerHTML = `
    <main data-region="page-surface"></main>
    <section id="downloads-panel" hidden>
      <button id="downloads-clear" type="button"></button>
      <button id="downloads-close" type="button"></button>
      <p id="downloads-empty"></p>
      <div id="downloads-list"></div>
    </section>
    <button id="open-downloads" type="button"></button>
    <span id="status-download" hidden></span>
  `
}

describe('downloads rendering', () => {
  it('shows an empty downloads list', () => {
    mount()
    const elements = getDownloadElements()
    renderDownloads(elements, { downloads: [] })
    expect(elements.panel.hidden).toBe(false)
    expect(elements.pageSurface.hidden).toBe(true)
    expect(elements.empty.textContent).toBe('No downloads yet.')
    expect(elements.clear.disabled).toBe(true)
  })

  it('renders progress, cancel, and a redacted URL', () => {
    mount()
    const elements = getDownloadElements()
    renderDownloads(elements, {
      downloads: [
        {
          id: 'dl-1',
          filename: 'report.txt',
          url: 'https://example.com/report.txt?token=super-secret',
          savePath: 'C:\\Downloads\\report.txt',
          receivedBytes: 25,
          totalBytes: 100,
          state: 'progressing',
          startedAt: 1,
          finishedAt: null
        }
      ]
    })
    renderDownloadStatus(elements, {
      downloads: [
        {
          id: 'dl-1',
          filename: 'report.txt',
          url: 'https://example.com/report.txt?token=super-secret',
          savePath: 'C:\\Downloads\\report.txt',
          receivedBytes: 25,
          totalBytes: 100,
          state: 'progressing',
          startedAt: 1,
          finishedAt: null
        }
      ]
    })

    expect(elements.list.textContent).toContain('report.txt')
    expect(elements.list.textContent).toContain('[redacted]')
    expect(elements.list.textContent).not.toContain('super-secret')
    expect(elements.list.querySelector('[data-cancel-download="dl-1"]')?.textContent).toBe('Cancel')
    expect(elements.status.textContent).toBe('Downloading report.txt 25%')

    hideDownloads(elements)
    expect(elements.panel.hidden).toBe(true)
    expect(elements.pageSurface.hidden).toBe(false)
  })

  it('offers open and show in folder for a finished download', () => {
    mount()
    const elements = getDownloadElements()
    renderDownloads(elements, {
      downloads: [
        {
          id: 'dl-2',
          filename: 'saved.txt',
          url: 'https://example.com/saved.txt',
          savePath: 'C:\\Downloads\\saved.txt',
          receivedBytes: 12,
          totalBytes: 12,
          state: 'completed',
          startedAt: 1,
          finishedAt: 2
        }
      ]
    })
    expect(elements.list.querySelector('[data-open-download="dl-2"]')?.textContent).toBe('Open')
    expect(elements.list.querySelector('[data-show-download="dl-2"]')?.textContent).toBe('Show in folder')
    expect(elements.clear.disabled).toBe(false)
  })
})
