import { describe, expect, it } from 'vitest'
import { TabManager } from '../src/main/browser/tab-manager'
import { collectAssistantContext, readFailureMessage } from '../src/main/context/collect'
import { sanitizeChromeControl, sanitizePageSnapshot } from '../src/main/context/sanitize'
import { FakeTabHost } from './helpers/fake-tab-host'

async function openManager(url = 'https://example.com/'): Promise<{ host: FakeTabHost; manager: TabManager; tabId: string }> {
  const host = new FakeTabHost()
  const manager = new TabManager(host)
  const created = await manager.createTab(url)
  const tabId = created.snapshot.activeTabId
  if (!tabId) {
    throw new Error('missing tab')
  }
  return { host, manager, tabId }
}

describe('page context collection', () => {
  it('reads the active page snapshot', async () => {
    const { host, manager, tabId } = await openManager()
    host.setPage(tabId, {
      url: 'https://example.com/',
      title: 'Example',
      selectedText: 'chosen',
      visibleText: 'Hello from the page',
      fields: []
    })

    const context = await collectAssistantContext(manager, { includePage: true })
    expect(context.page?.title).toBe('Example')
    expect(context.page?.selectedText).toBe('chosen')
    expect(context.page?.visibleText).toBe('Hello from the page')
    expect(context.preview).toContain('Hello from the page')
  })

  it('reports an empty page without failing', async () => {
    const { host, manager, tabId } = await openManager('lightspeed://newtab')
    host.setPage(tabId, {
      url: 'lightspeed://newtab',
      title: 'New Tab',
      selectedText: '',
      visibleText: '',
      fields: []
    })

    const context = await collectAssistantContext(manager, { includePage: true })
    expect(context.page?.empty).toBe(true)
    expect(context.page?.error).toBeNull()
    expect(context.preview).toContain('The page has no visible text.')
  })

  it('turns a failed page read into a context error', async () => {
    const { host, manager, tabId } = await openManager()
    host.failPageRead(tabId, 'The page is no longer available.')

    const context = await collectAssistantContext(manager, { includePage: true })
    expect(context.page?.error).toBe('The page is no longer available.')
    expect(context.page?.visibleText).toBe('')
    expect(context.preview).toContain('The page is no longer available.')
  })

  it('reports a cross-origin page read failure', async () => {
    const { host, manager, tabId } = await openManager('https://news.example/')
    host.failPageRead(
      tabId,
      "Blocked a frame with origin \"https://news.example\" from accessing a cross-origin frame."
    )

    const context = await collectAssistantContext(manager, { includePage: true })
    expect(context.page?.error).toMatch(/cross-origin/)
    expect(readFailureMessage(new Error('cross-origin frame'))).toMatch(/cross-origin/)
  })

  it('treats an unreadable snapshot as a failed read', async () => {
    const { host, manager, tabId } = await openManager()
    host.setPage(tabId, 'not-a-snapshot')

    const context = await collectAssistantContext(manager, { includePage: true })
    expect(context.page?.error).toBe('The page returned an unreadable snapshot.')
    expect(sanitizePageSnapshot(null)).toBeNull()
  })

  it('redacts chrome secrets supplied by the renderer', async () => {
    const { manager } = await openManager()
    const chrome = sanitizeChromeControl({
      id: 'assistant-hosted-key',
      label: 'Hosted API key',
      role: 'textbox',
      type: 'password',
      value: 'sk-live-should-not-leak',
      text: ''
    })

    const context = await collectAssistantContext(manager, {
      includePage: false,
      chrome
    })

    expect(context.page).toBeNull()
    expect(context.chrome?.value).toBe('[redacted]')
    expect(context.preview).not.toContain('sk-live-should-not-leak')
  })
})
