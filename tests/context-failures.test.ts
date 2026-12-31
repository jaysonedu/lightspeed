import { describe, expect, it } from 'vitest'
import { TabManager } from '../src/main/browser/tab-manager'
import { collectAssistantContext } from '../src/main/context/collect'
import { PAGE_CONTEXT_SCRIPT } from '../src/main/context/page-script'
import { sanitizeChromeControl, sanitizePageSnapshot } from '../src/main/context/sanitize'
import { extractChromeContext, extractPageContext } from '../src/main/context/extract'
import { FakeTabHost } from './helpers/fake-tab-host'

describe('context failure and edge paths', () => {
  it('reports that no tab is available', async () => {
    const context = await collectAssistantContext(new TabManager(new FakeTabHost()), { includePage: true })
    expect(context.page?.error).toBe('No active tab is available.')
    expect(context.preview).toContain('No active tab is available.')
  })

  it('collects chrome-only context without reading the page', async () => {
    const host = new FakeTabHost()
    const manager = new TabManager(host)
    const opened = await manager.createTab('https://example.com/')
    const tabId = opened.snapshot.activeTabId ?? ''
    host.failPageRead(tabId, 'should not be read')

    const context = await collectAssistantContext(manager, {
      includePage: false,
      chrome: {
        id: 'go-back',
        label: 'Back',
        role: 'button',
        type: 'button',
        value: '',
        text: '←'
      }
    })
    expect(context.page).toBeNull()
    expect(context.chrome?.label).toBe('Back')
    expect(context.preview).toContain('Chrome control')
  })

  it('fills missing snapshot fields from the active tab', async () => {
    const host = new FakeTabHost()
    const manager = new TabManager(host)
    const opened = await manager.createTab('https://example.com/docs')
    const tabId = opened.snapshot.activeTabId ?? ''
    host.setPage(tabId, { fields: [] })

    const context = await collectAssistantContext(manager, { includePage: true })
    expect(context.page?.url).toBe('https://example.com/docs')
    expect(context.page?.empty).toBe(true)
  })

  it('redacts query secrets and truncates a long chrome value', () => {
    const page = extractPageContext({
      url: 'https://example.com/?api_key=abcd1234',
      title: 'Docs',
      selectedText: '',
      visibleText: 'Hello',
      fields: []
    })
    expect(page.url).toContain('[redacted]')
    expect(page.url).not.toContain('abcd1234')

    const chrome = extractChromeContext({
      id: 'address-input',
      label: 'Address bar',
      role: 'textbox',
      type: 'text',
      value: `https://example.com/${'a'.repeat(600)}`,
      text: ''
    })
    expect(chrome.value.endsWith('…')).toBe(true)
  })

  it('sanitizes incomplete renderer payloads', () => {
    expect(sanitizeChromeControl({ value: 'x' })).toBeUndefined()
    expect(sanitizeChromeControl({ id: 'reload', label: 'Reload', value: 12 })).toMatchObject({
      id: 'reload',
      value: '12'
    })
    expect(sanitizePageSnapshot({ url: 1, title: null, selectedText: undefined, visibleText: 'Hi' })).toEqual({
      url: '1',
      title: '',
      selectedText: '',
      visibleText: 'Hi',
      fields: []
    })
  })

  it('reads selection, visible text, and form fields in the page script', () => {
    expect(PAGE_CONTEXT_SCRIPT).toContain('getSelection')
    expect(PAGE_CONTEXT_SCRIPT).toContain('innerText')
    expect(PAGE_CONTEXT_SCRIPT).toContain('querySelectorAll')
    expect(PAGE_CONTEXT_SCRIPT).toContain('autocomplete')
    expect(PAGE_CONTEXT_SCRIPT).toContain("input.getAttribute('type')")
  })
})
