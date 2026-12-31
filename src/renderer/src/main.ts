import { APP_NAME, APP_VERSION } from '../../shared/app-info'
import type { BrowserResult, BrowserSnapshot } from '../../shared/browser'
import {
  activeTab,
  getChromeElements,
  renderNavigation,
  renderTabs,
  reportViewport
} from './chrome'
import './styles.css'

let currentSnapshot: BrowserSnapshot = { tabs: [], activeTabId: null }

async function hydrateStatusBar(): Promise<void> {
  const nameEl = document.getElementById('status-app')
  const versionEl = document.getElementById('status-version')

  let name = APP_NAME
  let version = APP_VERSION

  if (window.lightspeed) {
    const info = await window.lightspeed.getAppInfo()
    name = info.name
    version = info.version
  }

  if (nameEl) {
    nameEl.textContent = name
  }
  if (versionEl) {
    versionEl.textContent = version
  }
}

function applySnapshot(snapshot: BrowserSnapshot): void {
  currentSnapshot = snapshot
  const elements = getChromeElements()
  renderTabs(elements.tabList, snapshot)
  renderNavigation(elements, snapshot)
}

async function runCommand(command: () => Promise<BrowserResult>): Promise<void> {
  const result = await command()
  applySnapshot(result.snapshot)
  if (!result.ok) {
    const status = document.getElementById('status-page')
    if (status) {
      status.textContent = result.error
    }
  }
}

async function startChrome(): Promise<void> {
  await hydrateStatusBar()

  if (!window.lightspeed) {
    return
  }

  const api = window.lightspeed
  const elements = getChromeElements()

  const syncViewport = (): void => {
    reportViewport(elements.pageSurface)
  }

  applySnapshot(await api.getBrowserState())
  syncViewport()

  api.onBrowserState((next) => {
    applySnapshot(next)
  })

  elements.newTab.addEventListener('click', () => {
    void runCommand(() => api.createTab())
  })

  elements.back.addEventListener('click', () => {
    const tab = activeTab(currentSnapshot)
    if (tab) {
      void runCommand(() => api.goBack(tab.id))
    }
  })

  elements.forward.addEventListener('click', () => {
    const tab = activeTab(currentSnapshot)
    if (tab) {
      void runCommand(() => api.goForward(tab.id))
    }
  })

  elements.reload.addEventListener('click', () => {
    const tab = activeTab(currentSnapshot)
    if (tab) {
      void runCommand(() => api.reload(tab.id))
    }
  })

  elements.addressForm.addEventListener('submit', (event) => {
    event.preventDefault()
    const tab = activeTab(currentSnapshot)
    if (tab) {
      void runCommand(() => api.navigate(tab.id, elements.addressInput.value))
    }
  })

  elements.tabList.addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof HTMLElement)) {
      return
    }

    const closeId = target.dataset.closeTab
    if (closeId) {
      event.preventDefault()
      event.stopPropagation()
      void runCommand(() => api.closeTab(closeId))
      return
    }

    const tabButton = target.closest('[data-tab-id]')
    const tabId = tabButton instanceof HTMLElement ? tabButton.dataset.tabId : undefined
    if (tabId) {
      void runCommand(() => api.activateTab(tabId))
    }
  })

  window.addEventListener('resize', syncViewport)
  new ResizeObserver(syncViewport).observe(elements.pageSurface)

  window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase()
    if ((event.ctrlKey || event.metaKey) && key === 'l') {
      event.preventDefault()
      elements.addressInput.focus()
      elements.addressInput.select()
    }
    if ((event.ctrlKey || event.metaKey) && key === 't') {
      event.preventDefault()
      void runCommand(() => api.createTab())
    }
    if ((event.ctrlKey || event.metaKey) && key === 'w') {
      event.preventDefault()
      const tab = activeTab(currentSnapshot)
      if (tab) {
        void runCommand(() => api.closeTab(tab.id))
      }
    }
    if ((event.ctrlKey || event.metaKey) && key === 'r') {
      event.preventDefault()
      const tab = activeTab(currentSnapshot)
      if (tab) {
        void runCommand(() => api.reload(tab.id))
      }
    }
    if (event.altKey && event.key === 'ArrowLeft') {
      event.preventDefault()
      const tab = activeTab(currentSnapshot)
      if (tab) {
        void runCommand(() => api.goBack(tab.id))
      }
    }
    if (event.altKey && event.key === 'ArrowRight') {
      event.preventDefault()
      const tab = activeTab(currentSnapshot)
      if (tab) {
        void runCommand(() => api.goForward(tab.id))
      }
    }
  })
}

void startChrome()
