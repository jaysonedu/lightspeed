import type { BrowserSnapshot, TabSnapshot } from '../../shared/browser'
import { displayUrl } from '../../shared/url'

type ChromeElements = {
  tabList: HTMLElement
  newTab: HTMLButtonElement
  back: HTMLButtonElement
  forward: HTMLButtonElement
  reload: HTMLButtonElement
  addressForm: HTMLFormElement
  addressInput: HTMLInputElement
  pageSurface: HTMLElement
  statusPage: HTMLElement
}

function requireElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id)
  if (!element) {
    throw new Error(`Missing chrome element #${id}`)
  }
  return element as T
}

export function getChromeElements(): ChromeElements {
  const pageSurface = document.querySelector('[data-region="page-surface"]')
  if (!(pageSurface instanceof HTMLElement)) {
    throw new Error('Missing page surface')
  }

  return {
    tabList: requireElement('tab-list'),
    newTab: requireElement('new-tab'),
    back: requireElement('go-back'),
    forward: requireElement('go-forward'),
    reload: requireElement('reload'),
    addressForm: requireElement('address-form'),
    addressInput: requireElement('address-input'),
    pageSurface,
    statusPage: requireElement('status-page')
  }
}

export function activeTab(snapshot: BrowserSnapshot): TabSnapshot | undefined {
  return snapshot.tabs.find((tab) => tab.id === snapshot.activeTabId)
}

export function renderTabs(tabList: HTMLElement, snapshot: BrowserSnapshot): void {
  tabList.replaceChildren()

  for (const tab of snapshot.tabs) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = tab.id === snapshot.activeTabId ? 'tab active' : 'tab'
    button.dataset.tabId = tab.id
    button.setAttribute('role', 'tab')
    button.setAttribute('aria-selected', tab.id === snapshot.activeTabId ? 'true' : 'false')
    button.dataset.ask = 'tab'
    button.dataset.askLabel = tab.title

    const title = document.createElement('span')
    title.className = 'tab-title'
    title.textContent = tab.isLoading ? `Loading ${tab.title}` : tab.title

    const close = document.createElement('span')
    close.className = 'tab-close'
    close.dataset.closeTab = tab.id
    close.setAttribute('aria-label', `Close ${tab.title}`)
    close.textContent = '×'

    button.append(title, close)
    tabList.append(button)
  }
}

export function renderNavigation(elements: ChromeElements, snapshot: BrowserSnapshot): void {
  const tab = activeTab(snapshot)
  elements.back.disabled = !tab?.canGoBack
  elements.forward.disabled = !tab?.canGoForward
  elements.reload.disabled = !tab

  if (document.activeElement !== elements.addressInput) {
    elements.addressInput.value = tab ? displayUrl(tab.url) : ''
  }

  if (!tab) {
    elements.statusPage.textContent = 'No tab'
    return
  }

  if (tab.error) {
    elements.statusPage.textContent = tab.error
    return
  }

  elements.statusPage.textContent = tab.isLoading ? `Loading ${tab.title}` : tab.title
}

export function reportViewport(pageSurface: HTMLElement): void {
  if (!window.lightspeed) {
    return
  }

  const rect = pageSurface.getBoundingClientRect()
  void window.lightspeed.setViewport({
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height
  })
}
