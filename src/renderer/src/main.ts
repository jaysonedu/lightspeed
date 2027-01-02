import { APP_NAME, APP_VERSION } from '../../shared/app-info'
import type { BrowserResult, BrowserSnapshot } from '../../shared/browser'
import type { ChromeControlSnapshot, ContextRequest } from '../../shared/context'
import {
  activeTab,
  getChromeElements,
  renderNavigation,
  renderTabs,
  reportViewport
} from './chrome'
import {
  appendAssistantToken,
  getAssistantElements,
  renderAssistant
} from './assistant'
import { findAskTarget, snapshotChromeControl } from './context-ask'
import { getIdeElements, renderIde } from './ide'
import { getMemoryElements, renderMemory } from './memory'
import {
  cleanIpcError,
  getIdeReviewElements,
  ideFingerprint,
  renderIdeReview,
  reviewStatus,
  statusFromError,
  type IdeReviewStatus
} from './ide-review'
import type { IdePublicState } from '../../shared/ide'
import {
  currentBookmark,
  getLibraryElements,
  hideLibrary,
  renderBookmarkButton,
  renderLibrary,
  type LibraryView
} from './library'
import {
  getDownloadElements,
  hideDownloads,
  renderDownloads,
  renderDownloadStatus
} from './downloads'
import { shouldRecordVisit, type LibrarySnapshot } from '../../shared/library'
import type { DownloadSnapshot } from '../../shared/downloads'
import './styles.css'

let currentSnapshot: BrowserSnapshot = { tabs: [], activeTabId: null }
let currentLibrary: LibrarySnapshot = { history: [], bookmarks: [] }
let currentDownloads: DownloadSnapshot = { downloads: [] }
let libraryView: LibraryView | null = null
let downloadsOpen = false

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
  syncBookmarkButton()
}

function syncBookmarkButton(): void {
  const tab = activeTab(currentSnapshot)
  const button = getLibraryElements().bookmarkPage
  const enabled = Boolean(tab && shouldRecordVisit(tab.url))
  renderBookmarkButton(button, Boolean(tab && currentBookmark(currentLibrary, tab.url)), enabled)
}

async function refreshLibraryView(api: NonNullable<Window['lightspeed']>): Promise<void> {
  if (!libraryView) {
    return
  }
  const elements = getLibraryElements()
  const query = elements.search.value
  const entries =
    libraryView === 'history' ? await api.searchHistory(query) : await api.searchBookmarks(query)
  renderLibrary(elements, libraryView, entries, query)
  reportViewport(elements.pageSurface)
}

async function openLibraryView(api: NonNullable<Window['lightspeed']>, view: LibraryView): Promise<void> {
  closeDownloadsView(false)
  libraryView = view
  const elements = getLibraryElements()
  elements.search.value = ''
  await refreshLibraryView(api)
}

function closeLibraryView(): void {
  libraryView = null
  const elements = getLibraryElements()
  hideLibrary(elements)
  if (!downloadsOpen) {
    reportViewport(elements.pageSurface)
  }
}

function openDownloadsView(): void {
  closeLibraryView()
  downloadsOpen = true
  const elements = getDownloadElements()
  renderDownloads(elements, currentDownloads)
  reportViewport(elements.pageSurface)
}

function closeDownloadsView(restoreViewport = true): void {
  downloadsOpen = false
  const elements = getDownloadElements()
  hideDownloads(elements)
  if (restoreViewport && !libraryView) {
    reportViewport(elements.pageSurface)
  }
}

function applyDownloads(snapshot: DownloadSnapshot): void {
  currentDownloads = snapshot
  const elements = getDownloadElements()
  renderDownloadStatus(elements, snapshot)
  if (downloadsOpen) {
    renderDownloads(elements, snapshot)
  }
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

  await startAssistant(api)
  startContextAsk(api)
  const memory = getMemoryElements()
  const showMemory = (state: Awaited<ReturnType<typeof api.getSessionMemory>>): void => renderMemory(memory, state)
  api.onSessionMemory(showMemory)
  showMemory(await api.getSessionMemory())
  memory.toggle.addEventListener('click', () => {
    void api.setSessionMemory(memory.toggle.dataset.enabled !== 'true').then(showMemory)
  })
  memory.clear.addEventListener('click', () => {
    void api.clearSessionMemory().then((state) => {
      showMemory(state)
      memory.status.textContent = state.enabled ? 'Session memory cleared' : 'Cleared · paused'
    })
  })
  await startIde(api)
  await startLibrary(api)
  await startDownloads(api)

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
    if ((event.ctrlKey || event.metaKey) && key === 'j') {
      event.preventDefault()
      if (downloadsOpen) {
        closeDownloadsView()
      } else {
        openDownloadsView()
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

async function startAssistant(api: NonNullable<Window['lightspeed']>): Promise<void> {
  const elements = getAssistantElements()
  renderAssistant(elements, await api.getAssistantState())

  api.onAssistantEvent((event) => {
    if (event.type === 'snapshot') {
      renderAssistant(elements, event.snapshot)
      return
    }
    appendAssistantToken(elements.messages, event.messageId, event.text)
  })

  elements.settingsToggle.addEventListener('click', () => {
    elements.settingsForm.hidden = !elements.settingsForm.hidden
    if (!elements.settingsForm.hidden) {
      elements.settingsForm.scrollIntoView({ block: 'nearest' })
    }
  })

  elements.provider.addEventListener('change', () => {
    void api.updateAssistantSettings({ provider: elements.provider.value === 'hosted' ? 'hosted' : 'local' })
  })

  elements.model.addEventListener('change', () => {
    void api.updateAssistantSettings({ model: elements.model.value })
  })

  elements.settingsForm.addEventListener('submit', (event) => {
    event.preventDefault()
    const hostedApiKey = elements.hostedKey.value.trim()
    void api
      .updateAssistantSettings({
        provider: elements.provider.value === 'hosted' ? 'hosted' : 'local',
        model: elements.model.value,
        localBaseUrl: elements.localUrl.value,
        hostedBaseUrl: elements.hostedUrl.value,
        ...(hostedApiKey ? { hostedApiKey } : {})
      })
      .then(() => {
        elements.hostedKey.value = ''
        elements.settingsForm.hidden = true
      })
  })

  elements.clearKey.addEventListener('click', () => {
    void api.updateAssistantSettings({ clearHostedKey: true }).then(() => {
      elements.hostedKey.value = ''
    })
  })

  elements.form.addEventListener('submit', (event) => {
    event.preventDefault()
    const prompt = elements.input.value
    if (pendingContext?.ide) {
      sendWithIdeContext(api, elements, prompt, pendingContext)
      return
    }
    elements.input.value = ''
    const payload = pendingContext
      ? {
          prompt,
          attachContext: true,
          includePage: pendingContext.includePage,
          chrome: pendingContext.chrome
        }
      : prompt
    void api
      .sendAssistantMessage(payload)
      .then(() => {
        clearPendingContext()
      })
      .catch((error: unknown) => {
        elements.status.textContent = error instanceof Error ? error.message : 'The assistant request failed.'
      })
  })

  elements.stop.addEventListener('click', () => {
    void api.cancelAssistant()
  })
}

type PendingContext = {
  includePage: boolean
  chrome?: ChromeControlSnapshot
  ide?: { reviewId: string; fingerprint: string | null; status: IdeReviewStatus }
}

type Api = NonNullable<Window['lightspeed']>

let pendingContext: PendingContext | null = null
let ideState: IdePublicState | null = null
let previewRequest = 0
let sendingIde = false

function showIdeReview(): void {
  const ide = pendingContext?.ide
  renderIdeReview(getIdeReviewElements(), ide ? { status: ide.status, includePage: pendingContext?.includePage ?? false } : null)
}

function syncIdeReview(state: IdePublicState): void {
  ideState = state
  const ide = pendingContext?.ide
  if (ide && !sendingIde) {
    const next = reviewStatus(ide.fingerprint, ideFingerprint(state))
    // Once stale, a preview stays stale until the user refreshes it.
    ide.status = next === 'fresh' && ide.status !== 'fresh' ? 'changed' : next
    showIdeReview()
  }
}

function sendWithIdeContext(
  api: Api,
  elements: ReturnType<typeof getAssistantElements>,
  prompt: string,
  pending: PendingContext
): void {
  const ide = pending.ide
  if (!ide || sendingIde) {
    return
  }
  if (ide.status !== 'fresh') {
    contextElements().panel.scrollIntoView({ block: 'nearest' })
    return
  }
  sendingIde = true
  elements.input.value = ''
  void api
    .sendAssistantMessage({ prompt, attachContext: true, includePage: pending.includePage, includeIde: true, reviewId: ide.reviewId })
    .then(() => {
      sendingIde = false
      if (pendingContext === pending) {
        clearPendingContext()
      }
    })
    .catch((error: unknown) => {
      sendingIde = false
      elements.input.value = prompt
      const status = statusFromError(error)
      if (status) {
        ide.status = status
        showIdeReview()
        contextElements().panel.scrollIntoView({ block: 'nearest' })
        void api.getIdeState().then(syncIdeReview)
        return
      }
      elements.status.textContent = cleanIpcError(error, 'The assistant request failed.')
      if (ideState) {
        syncIdeReview(ideState)
      }
    })
}

function requestWithIde(request: ContextRequest): ContextRequest {
  return pendingContext?.ide ? { ...request, includeIde: true } : request
}

function previewOrReport(api: Api, request: ContextRequest): void {
  void previewContext(api, request).catch((error: unknown) => {
    const status = document.getElementById('assistant-status')
    if (status) {
      status.textContent = cleanIpcError(error, 'The context could not be read.')
    }
  })
}

function contextElements(): {
  panel: HTMLElement
  preview: HTMLElement
  cancel: HTMLButtonElement
  askPage: HTMLButtonElement
  menu: HTMLElement
  menuAction: HTMLButtonElement
} {
  return {
    panel: requireHtml('assistant-context'),
    preview: requireHtml('assistant-context-preview'),
    cancel: requireHtml('assistant-context-cancel') as HTMLButtonElement,
    askPage: requireHtml('ask-page') as HTMLButtonElement,
    menu: requireHtml('ask-menu'),
    menuAction: requireHtml('ask-menu-action') as HTMLButtonElement
  }
}

function requireHtml(id: string): HTMLElement {
  const element = document.getElementById(id)
  if (!element) {
    throw new Error(`Missing element #${id}`)
  }
  return element
}

function clearPendingContext(): void {
  pendingContext = null
  previewRequest += 1
  showIdeReview()
  const elements = contextElements()
  elements.panel.hidden = true
  elements.preview.textContent = ''
}

async function previewContext(
  api: NonNullable<Window['lightspeed']>,
  request: ContextRequest
): Promise<void> {
  const elements = contextElements()
  previewRequest += 1
  const ticket = previewRequest
  const fingerprint = ideFingerprint(ideState)
  const context = await api.previewAssistantContext(request)
  if (ticket !== previewRequest) {
    return
  }
  pendingContext = {
    includePage: request.includePage,
    chrome: request.chrome,
    ide: context.reviewId
      ? { reviewId: context.reviewId, fingerprint, status: reviewStatus(fingerprint, ideFingerprint(ideState)) }
      : undefined
  }
  showIdeReview()
  elements.preview.textContent = context.preview
  elements.panel.hidden = false
  document.getElementById('assistant-input')?.focus()
  elements.panel.scrollIntoView({ block: 'nearest' })
}

function hideAskMenu(): void {
  contextElements().menu.hidden = true
}

function showAskMenu(x: number, y: number, chrome: ChromeControlSnapshot): void {
  const elements = contextElements()
  elements.menu.hidden = false
  elements.menu.style.left = `${Math.min(x, window.innerWidth - 240)}px`
  elements.menu.style.top = `${Math.min(y, window.innerHeight - 56)}px`
  elements.menu.dataset.askId = chrome.id
  elements.menuAction.focus()
  pendingChromeAsk = chrome
}

let pendingChromeAsk: ChromeControlSnapshot | null = null

function startContextAsk(api: NonNullable<Window['lightspeed']>): void {
  const elements = contextElements()

  elements.askPage.addEventListener('click', () => {
    void previewContext(api, requestWithIde({ includePage: true })).catch((error: unknown) => {
      const status = document.getElementById('assistant-status')
      if (status) {
        status.textContent = error instanceof Error ? error.message : 'The page context could not be read.'
      }
    })
  })

  elements.cancel.addEventListener('click', () => {
    clearPendingContext()
  })

  const review = getIdeReviewElements()
  review.togglePage.addEventListener('click', () => {
    if (pendingContext?.ide) {
      previewOrReport(api, { includePage: !pendingContext.includePage, includeIde: true, chrome: pendingContext.chrome })
    }
  })
  review.refresh.addEventListener('click', () => {
    if (pendingContext?.ide) {
      previewOrReport(api, { includePage: pendingContext.includePage, includeIde: true, chrome: pendingContext.chrome })
    }
  })
  requireHtml('ide-ask').addEventListener('click', () => {
    previewOrReport(api, {
      includePage: pendingContext?.includePage ?? false,
      includeIde: true,
      chrome: pendingContext?.chrome
    })
  })

  document.addEventListener('contextmenu', (event) => {
    const control = findAskTarget(event.target)
    if (!control) {
      hideAskMenu()
      return
    }
    event.preventDefault()
    showAskMenu(event.clientX, event.clientY, snapshotChromeControl(control))
  })

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      hideAskMenu()
      return
    }
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) {
      return
    }
    const control = findAskTarget(document.activeElement)
    if (!control) {
      return
    }
    event.preventDefault()
    const rect = control.getBoundingClientRect()
    showAskMenu(rect.left, rect.bottom + 4, snapshotChromeControl(control))
  })

  elements.menuAction.addEventListener('click', () => {
    const chrome = pendingChromeAsk
    hideAskMenu()
    if (!chrome) {
      return
    }
    void previewContext(api, requestWithIde({ includePage: true, chrome })).catch((error: unknown) => {
      const status = document.getElementById('assistant-status')
      if (status) {
        status.textContent = error instanceof Error ? error.message : 'The control context could not be read.'
      }
    })
  })

  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Node) || !elements.menu.contains(event.target)) {
      hideAskMenu()
    }
  })
}

async function startLibrary(api: NonNullable<Window['lightspeed']>): Promise<void> {
  const elements = getLibraryElements()
  currentLibrary = await api.getLibraryState()
  syncBookmarkButton()
  api.onLibraryState((snapshot) => {
    currentLibrary = snapshot
    syncBookmarkButton()
    void refreshLibraryView(api)
  })

  elements.openHistory.addEventListener('click', () => {
    void openLibraryView(api, 'history')
  })
  elements.openBookmarks.addEventListener('click', () => {
    void openLibraryView(api, 'bookmarks')
  })
  elements.close.addEventListener('click', () => {
    closeLibraryView()
  })
  elements.search.addEventListener('input', () => {
    void refreshLibraryView(api)
  })
  elements.clear.addEventListener('click', () => {
    void api.clearHistory().then((result) => {
      currentLibrary = result.snapshot
      void refreshLibraryView(api)
    })
  })
  elements.bookmarkPage.addEventListener('click', () => {
    const tab = activeTab(currentSnapshot)
    if (!tab || !shouldRecordVisit(tab.url)) {
      return
    }
    const existing = currentBookmark(currentLibrary, tab.url)
    const command = existing ? api.removeBookmark(existing.id) : api.addBookmark(tab.title, tab.url)
    void command.then((result) => {
      currentLibrary = result.snapshot
      syncBookmarkButton()
      if (!result.ok && result.error) {
        const status = document.getElementById('status-page')
        if (status) {
          status.textContent = result.error
        }
      }
    })
  })
  elements.list.addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof HTMLElement)) {
      return
    }
    const removeId = target.closest('[data-remove-bookmark]')
    if (removeId instanceof HTMLElement && removeId.dataset.removeBookmark) {
      void api.removeBookmark(removeId.dataset.removeBookmark).then((result) => {
        currentLibrary = result.snapshot
        syncBookmarkButton()
        void refreshLibraryView(api)
      })
      return
    }
    const open = target.closest('[data-open-library]')
    if (!(open instanceof HTMLElement) || !open.dataset.openLibrary) {
      return
    }
    const kind = open.dataset.libraryKind === 'bookmark' ? 'bookmark' : 'history'
    const tab = activeTab(currentSnapshot)
    if (!tab) {
      return
    }
    void api.openLibraryEntry(kind, open.dataset.openLibrary).then((result) => {
      if (!result.ok || !result.url) {
        return
      }
      closeLibraryView()
      void runCommand(() => api.navigate(tab.id, result.url ?? ''))
    })
  })
}

async function startDownloads(api: NonNullable<Window['lightspeed']>): Promise<void> {
  const elements = getDownloadElements()
  applyDownloads(await api.getDownloadState())
  api.onDownloadState((snapshot) => {
    applyDownloads(snapshot)
  })

  elements.open.addEventListener('click', () => {
    if (downloadsOpen) {
      closeDownloadsView()
      return
    }
    openDownloadsView()
  })
  elements.close.addEventListener('click', () => {
    closeDownloadsView()
  })
  elements.clear.addEventListener('click', () => {
    void api.clearDownloads().then((result) => {
      applyDownloads(result.snapshot)
      if (!result.ok && result.error) {
        const status = document.getElementById('status-page')
        if (status) {
          status.textContent = result.error
        }
      }
    })
  })
  elements.status.addEventListener('click', () => {
    openDownloadsView()
  })
  elements.list.addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof HTMLElement)) {
      return
    }
    const cancel = target.closest('[data-cancel-download]')
    if (cancel instanceof HTMLElement && cancel.dataset.cancelDownload) {
      void api.cancelDownload(cancel.dataset.cancelDownload).then((result) => {
        applyDownloads(result.snapshot)
      })
      return
    }
    const open = target.closest('[data-open-download]')
    if (open instanceof HTMLElement && open.dataset.openDownload) {
      void api.openDownload(open.dataset.openDownload).then((result) => {
        applyDownloads(result.snapshot)
        const status = document.getElementById('status-page')
        if (status) {
          status.textContent = result.ok
            ? 'Opened the downloaded file.'
            : result.declined
              ? 'The downloaded file was not opened.'
              : result.error ?? 'The download could not be opened.'
        }
      })
      return
    }
    const show = target.closest('[data-show-download]')
    if (show instanceof HTMLElement && show.dataset.showDownload) {
      void api.showDownload(show.dataset.showDownload).then((result) => {
        applyDownloads(result.snapshot)
        const status = document.getElementById('status-page')
        if (status) {
          status.textContent = result.ok ? 'Showing the downloaded file in its folder.' : result.error ?? 'The download folder could not be opened.'
        }
      })
    }
  })
}

async function startIde(api: NonNullable<Window['lightspeed']>): Promise<void> {
  const elements = getIdeElements()
  const show = (state: IdePublicState): void => {
    renderIde(elements, state)
    syncIdeReview(state)
  }
  show(await api.getIdeState())
  api.onIdeState(show)

  elements.connect.addEventListener('click', () => {
    void api
      .connectIde()
      .then(async (state) => {
        show(state)
        if (state.companionUrl) {
          await runCommand(() => api.createTab(state.companionUrl ?? undefined))
        }
      })
      .catch((error: unknown) => {
        elements.detail.textContent = error instanceof Error ? error.message : 'The IDE bridge could not start.'
      })
  })

  elements.disconnect.addEventListener('click', () => {
    void api
      .disconnectIde()
      .then((state) => {
        show(state)
      })
      .catch((error: unknown) => {
        elements.detail.textContent = error instanceof Error ? error.message : 'The IDE could not be disconnected.'
      })
  })

  elements.send.addEventListener('click', () => {
    void api
      .sendIdeContext()
      .then((state) => {
        show(state)
        elements.detail.textContent = 'Sent the current page context and assistant reply to the IDE.'
      })
      .catch((error: unknown) => {
        elements.detail.textContent = error instanceof Error ? error.message : 'Context could not be sent to the IDE.'
      })
  })
}

void startChrome()
