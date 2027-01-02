import type { AppInfo } from './app-info'
import type {
  AssistantEvent,
  AssistantSettingsUpdate,
  AssistantSnapshot
} from './assistant'
import type { BrowserResult, BrowserSnapshot, ViewportBounds } from './browser'
import type { AssistantContext, ContextRequest, SendAssistantPayload } from './context'
import type { IdePublicState } from './ide'
import type { SessionMemoryState } from './memory'
import type { DownloadActionResult, DownloadSnapshot } from './downloads'
import type { BookmarkEntry, HistoryEntry, LibraryResult, LibrarySnapshot } from './library'

export type LightspeedApi = {
  getAppInfo: () => Promise<AppInfo>
  getBrowserState: () => Promise<BrowserSnapshot>
  createTab: (url?: string) => Promise<BrowserResult>
  closeTab: (tabId: string) => Promise<BrowserResult>
  activateTab: (tabId: string) => Promise<BrowserResult>
  navigate: (tabId: string, input: string) => Promise<BrowserResult>
  goBack: (tabId: string) => Promise<BrowserResult>
  goForward: (tabId: string) => Promise<BrowserResult>
  reload: (tabId: string) => Promise<BrowserResult>
  setViewport: (bounds: ViewportBounds) => Promise<void>
  onBrowserState: (listener: (snapshot: BrowserSnapshot) => void) => () => void
  getAssistantState: () => Promise<AssistantSnapshot>
  updateAssistantSettings: (update: AssistantSettingsUpdate) => Promise<AssistantSnapshot>
  sendAssistantMessage: (payload: string | SendAssistantPayload) => Promise<AssistantSnapshot>
  cancelAssistant: () => Promise<AssistantSnapshot>
  previewAssistantContext: (request: ContextRequest) => Promise<AssistantContext>
  onAssistantEvent: (listener: (event: AssistantEvent) => void) => () => void
  getSessionMemory: () => Promise<SessionMemoryState>
  setSessionMemory: (enabled: boolean) => Promise<SessionMemoryState>
  clearSessionMemory: () => Promise<SessionMemoryState>
  onSessionMemory: (listener: (state: SessionMemoryState) => void) => () => void
  getIdeState: () => Promise<IdePublicState>
  connectIde: () => Promise<IdePublicState>
  disconnectIde: () => Promise<IdePublicState>
  sendIdeContext: () => Promise<IdePublicState>
  onIdeState: (listener: (state: IdePublicState) => void) => () => void
  getLibraryState: () => Promise<LibrarySnapshot>
  searchHistory: (query: string) => Promise<HistoryEntry[]>
  searchBookmarks: (query: string) => Promise<BookmarkEntry[]>
  clearHistory: () => Promise<LibraryResult>
  addBookmark: (title: string, url: string) => Promise<LibraryResult>
  removeBookmark: (id: string) => Promise<LibraryResult>
  openLibraryEntry: (kind: 'history' | 'bookmark', id: string) => Promise<{ ok: boolean; error?: string; url: string | null }>
  onLibraryState: (listener: (snapshot: LibrarySnapshot) => void) => () => void
  getDownloadState: () => Promise<DownloadSnapshot>
  cancelDownload: (id: string) => Promise<DownloadActionResult>
  clearDownloads: () => Promise<DownloadActionResult>
  openDownload: (id: string) => Promise<DownloadActionResult>
  showDownload: (id: string) => Promise<DownloadActionResult>
  onDownloadState: (listener: (snapshot: DownloadSnapshot) => void) => () => void
}
