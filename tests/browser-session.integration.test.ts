import { describe, expect, it } from 'vitest'
import { HOME_URL } from '../src/shared/browser'
import { readNavigateInput } from '../src/main/browser/commands'
import { fallbackViewport } from '../src/main/browser/layout'
import { TabManager } from '../src/main/browser/tab-manager'
import { resolveNavigationInput } from '../src/shared/url'
import { FakeTabHost } from './helpers/fake-tab-host'

describe('browser session integration', () => {
  it('runs a full tab and navigation session', async () => {
    const host = new FakeTabHost()
    const manager = new TabManager(host)
    manager.setViewport(fallbackViewport(1280, 840))

    const opened = await manager.createTab()
    const firstId = opened.snapshot.activeTabId
    if (!firstId) {
      throw new Error('Expected the first tab')
    }

    const search = resolveNavigationInput('lightspeed browser')
    expect(search.ok).toBe(true)
    if (!search.ok) {
      return
    }

    const navigated = await manager.navigate(
      readNavigateInput({ tabId: firstId, input: 'lightspeed browser' }).tabId,
      'lightspeed browser'
    )
    expect(navigated.snapshot.tabs[0]?.url).toBe(search.url)

    const second = await manager.createTab('example.com')
    const secondId = second.snapshot.activeTabId
    if (!secondId) {
      throw new Error('Expected the second tab')
    }

    expect(host.tabs.get(firstId)?.visible).toBe(false)
    expect(host.tabs.get(secondId)?.visible).toBe(true)
    expect(host.tabs.get(secondId)?.bounds.width).toBe(960)

    await manager.navigate(secondId, 'https://example.org/')
    await manager.goBack(secondId)
    expect(manager.getSnapshot().tabs.find((tab) => tab.id === secondId)?.url).toBe('https://example.com/')

    const blocked = await manager.navigate(secondId, 'file:///etc/passwd')
    expect(blocked.ok).toBe(false)
    expect(manager.getSnapshot().tabs.find((tab) => tab.id === secondId)?.url).toBe('https://example.com/')

    await manager.activateTab(firstId)
    expect(host.tabs.get(firstId)?.visible).toBe(true)
    expect(host.tabs.get(secondId)?.visible).toBe(false)

    await manager.closeTab(firstId)
    await manager.closeTab(secondId)
    const remaining = manager.getSnapshot()
    expect(remaining.tabs).toHaveLength(1)
    expect(remaining.tabs[0]?.url).toBe(HOME_URL)
    expect(host.tabs.get(remaining.tabs[0]?.id ?? '')?.destroyed).toBe(false)
  })

  it('keeps independent history on each tab', async () => {
    const host = new FakeTabHost()
    const manager = new TabManager(host)
    const first = await manager.createTab('https://one.example/')
    const firstId = first.snapshot.activeTabId
    const second = await manager.createTab('https://two.example/')
    const secondId = second.snapshot.activeTabId
    if (!firstId || !secondId) {
      throw new Error('Expected two tabs')
    }

    await manager.navigate(firstId, 'https://one.example/docs')
    await manager.activateTab(secondId)
    await manager.navigate(secondId, 'https://two.example/docs')

    await manager.activateTab(firstId)
    const back = await manager.goBack(firstId)
    expect(back.snapshot.tabs.find((tab) => tab.id === firstId)?.url).toBe('https://one.example/')
    expect(back.snapshot.tabs.find((tab) => tab.id === secondId)?.url).toBe('https://two.example/docs')
  })
})
