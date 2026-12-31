import type { AppInfo } from './app-info'
import type {
  AssistantEvent,
  AssistantSettingsUpdate,
  AssistantSnapshot
} from './assistant'
import type { BrowserResult, BrowserSnapshot, ViewportBounds } from './browser'
import type { AssistantContext, ContextRequest, SendAssistantPayload } from './context'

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
}
