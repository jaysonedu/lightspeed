import { describe, expect, it } from 'vitest'
import { HOME_URL } from '../src/shared/browser'
import { TabManager } from '../src/main/browser/tab-manager'
import { FakeTabHost } from './helpers/fake-tab-host'

describe('tab manager failure paths', () => {
  it('does not open a tab for a blocked address', async () => {
    const manager = new TabManager(new FakeTabHost())
    const created = await manager.createTab('javascript:alert(1)')
    expect(created.ok).toBe(false)
    expect(created.snapshot.tabs).toHaveLength(0)
  })

  it('records a failed first load on a new tab', async () => {
    const host = new FakeTabHost()
    const manager = new TabManager(host)
    const opened = await manager.createTab()
    const tabId = opened.snapshot.activeTabId
    if (!tabId) {
      throw new Error('missing tab')
    }
    host.failNextLoad(tabId, 'ERR_FAILED')
    const failed = await manager.navigate(tabId, 'https://down.example/')
    expect(failed).toMatchObject({ ok: false, error: 'ERR_FAILED' })
  })

  it('keeps the active tab when a background tab closes', async () => {
    const manager = new TabManager(new FakeTabHost())
    const first = await manager.createTab('https://one.example/')
    const firstId = first.snapshot.activeTabId
    const second = await manager.createTab('https://two.example/')
    const secondId = second.snapshot.activeTabId
    if (!firstId || !secondId) {
      throw new Error('missing tabs')
    }
    await manager.activateTab(firstId)
    const closed = await manager.closeTab(secondId)
    expect(closed.snapshot.activeTabId).toBe(firstId)
    expect(closed.snapshot.tabs).toHaveLength(1)
  })

  it('notifies listeners and stops after unsubscribe', async () => {
    const manager = new TabManager(new FakeTabHost())
    const seen: number[] = []
    const stop = manager.onChange((snapshot) => {
      seen.push(snapshot.tabs.length)
    })
    await manager.createTab()
    stop()
    await manager.createTab('https://example.com/')
    expect(seen.at(-1)).toBe(1)
  })

  it('updates the active tab bounds when the viewport changes', async () => {
    const host = new FakeTabHost()
    const manager = new TabManager(host)
    const opened = await manager.createTab()
    const tabId = opened.snapshot.activeTabId ?? ''
    manager.setViewport({ x: 0, y: 88, width: 640, height: 400 })
    expect(host.tabs.get(tabId)?.bounds).toEqual({ x: 0, y: 88, width: 640, height: 400 })
  })

  it('returns no active tab before the first page opens', () => {
    const manager = new TabManager(new FakeTabHost())
    expect(manager.getActiveTab()).toBeNull()
  })

  it('destroys every tab host handle', async () => {
    const host = new FakeTabHost()
    const manager = new TabManager(host)
    const opened = await manager.createTab()
    const tabId = opened.snapshot.activeTabId ?? ''
    manager.destroy()
    expect(host.tabs.get(tabId)?.destroyed).toBe(true)
    expect(manager.getSnapshot().tabs).toHaveLength(0)
    expect(manager.getSnapshot().activeTabId).toBeNull()
  })

  it('opens a search URL from a plain query', async () => {
    const manager = new TabManager(new FakeTabHost())
    const opened = await manager.createTab('lightspeed browser')
    expect(opened.ok).toBe(true)
    expect(opened.snapshot.tabs[0]?.url).toContain('duckduckgo.com')
    expect(opened.snapshot.tabs[0]?.url).not.toBe(HOME_URL)
  })
})
