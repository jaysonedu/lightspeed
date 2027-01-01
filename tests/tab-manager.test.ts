import { describe, expect, it } from 'vitest'
import { HOME_URL } from '../src/shared/browser'
import { TabManager } from '../src/main/browser/tab-manager'
import { FakeTabHost } from './helpers/fake-tab-host'

async function openHome(): Promise<{ host: FakeTabHost; manager: TabManager; tabId: string }> {
  const host = new FakeTabHost()
  const manager = new TabManager(host)
  const created = await manager.createTab()
  const tabId = created.snapshot.activeTabId
  if (!tabId) {
    throw new Error('Expected a tab')
  }
  return { host, manager, tabId }
}

describe('tab manager lifecycle', () => {
  it('creates a home tab and makes it active', async () => {
    const { manager, tabId } = await openHome()
    const snapshot = manager.getSnapshot()

    expect(snapshot.tabs).toHaveLength(1)
    expect(snapshot.activeTabId).toBe(tabId)
    expect(snapshot.tabs[0]?.url).toBe(HOME_URL)
    expect(snapshot.tabs[0]?.title).toBe(HOME_URL)
  })

  it('opens additional tabs and activates the newest one', async () => {
    const { manager } = await openHome()
    const second = await manager.createTab('example.com')

    expect(second.ok).toBe(true)
    expect(second.snapshot.tabs).toHaveLength(2)
    expect(second.snapshot.tabs[1]?.url).toBe('https://example.com/')
    expect(second.snapshot.activeTabId).toBe(second.snapshot.tabs[1]?.id)
  })

  it('closes a tab and activates the neighbor', async () => {
    const { manager, tabId } = await openHome()
    const second = await manager.createTab('https://example.com/')
    const secondId = second.snapshot.activeTabId
    if (!secondId) {
      throw new Error('Expected second tab')
    }

    const closed = await manager.closeTab(secondId)
    expect(closed.ok).toBe(true)
    expect(closed.snapshot.tabs).toHaveLength(1)
    expect(closed.snapshot.activeTabId).toBe(tabId)
  })

  it('replaces the last closed tab with a fresh home tab', async () => {
    const { manager, tabId } = await openHome()
    const closed = await manager.closeTab(tabId)

    expect(closed.ok).toBe(true)
    expect(closed.snapshot.tabs).toHaveLength(1)
    expect(closed.snapshot.tabs[0]?.id).not.toBe(tabId)
    expect(closed.snapshot.tabs[0]?.url).toBe(HOME_URL)
  })

  it('rejects commands for a missing tab', async () => {
    const { manager } = await openHome()
    await expect(manager.closeTab('missing')).resolves.toMatchObject({
      ok: false,
      error: 'That tab is no longer open.'
    })
    await expect(manager.activateTab('missing')).resolves.toMatchObject({ ok: false })
    await expect(manager.navigate('missing', 'example.com')).resolves.toMatchObject({ ok: false })
  })
})

describe('tab manager navigation', () => {
  it('navigates the active tab and records history', async () => {
    const { manager, tabId } = await openHome()
    const navigated = await manager.navigate(tabId, 'example.com')

    expect(navigated.ok).toBe(true)
    expect(navigated.snapshot.tabs[0]?.url).toBe('https://example.com/')
    expect(navigated.snapshot.tabs[0]?.canGoBack).toBe(true)
    expect(navigated.snapshot.tabs[0]?.canGoForward).toBe(false)
  })

  it('moves backward and forward through history', async () => {
    const { manager, tabId } = await openHome()
    await manager.navigate(tabId, 'https://example.com/')
    await manager.navigate(tabId, 'https://example.org/')

    const back = await manager.goBack(tabId)
    expect(back.ok).toBe(true)
    expect(back.snapshot.tabs[0]?.url).toBe('https://example.com/')
    expect(back.snapshot.tabs[0]?.canGoForward).toBe(true)

    const forward = await manager.goForward(tabId)
    expect(forward.snapshot.tabs[0]?.url).toBe('https://example.org/')
  })

  it('reloads the current page without dropping history', async () => {
    const { manager, tabId } = await openHome()
    await manager.navigate(tabId, 'https://example.com/')
    const reloaded = await manager.reload(tabId)

    expect(reloaded.ok).toBe(true)
    expect(reloaded.snapshot.tabs[0]?.url).toBe('https://example.com/')
    expect(reloaded.snapshot.tabs[0]?.canGoBack).toBe(true)
  })

  it('refuses back and forward when history cannot move', async () => {
    const { manager, tabId } = await openHome()
    await expect(manager.goBack(tabId)).resolves.toMatchObject({
      ok: false,
      error: 'This tab has no earlier page.'
    })
    await expect(manager.goForward(tabId)).resolves.toMatchObject({
      ok: false,
      error: 'This tab has no later page.'
    })
  })

  it('leaves the current page unchanged when the address is blocked', async () => {
    const { manager, tabId } = await openHome()
    await manager.navigate(tabId, 'https://example.com/')
    const blocked = await manager.navigate(tabId, 'javascript:alert(1)')

    expect(blocked.ok).toBe(false)
    expect(blocked.snapshot.tabs[0]?.url).toBe('https://example.com/')
  })

  it('keeps history when a new tab is navigated before its first load finishes', async () => {
    const { host, manager } = await openHome()
    host.holdLoads()
    const creating = manager.createTab()
    await Promise.resolve()
    const snapshot = manager.getSnapshot()
    const tabId = snapshot.activeTabId
    if (!tabId || snapshot.tabs.length !== 2) {
      throw new Error('Expected the new tab')
    }
    const navigating = manager.navigate(tabId, 'https://example.com/')
    host.releaseLoads()
    await creating
    const navigated = await navigating

    expect(navigated.ok).toBe(true)
    expect(navigated.snapshot.tabs.find((tab) => tab.id === tabId)?.url).toBe('https://example.com/')
    expect(navigated.snapshot.tabs.find((tab) => tab.id === tabId)?.canGoBack).toBe(true)
  })

  it('records a load failure on the tab', async () => {
    const { host, manager, tabId } = await openHome()
    host.failNextLoad(tabId, 'ERR_NAME_NOT_RESOLVED')
    const failed = await manager.navigate(tabId, 'https://missing.invalid/')

    expect(failed.ok).toBe(false)
    expect(failed.snapshot.tabs[0]?.error).toBe('ERR_NAME_NOT_RESOLVED')
    expect(failed.snapshot.tabs[0]?.isLoading).toBe(false)
  })
})
