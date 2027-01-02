import type { ViewportBounds } from '../../shared/browser'

export type TabHostEvents = {
  onUrl: (url: string) => void
  onTitle: (title: string) => void
  onLoading: (isLoading: boolean) => void
  onHistory: (state: { canGoBack: boolean; canGoForward: boolean }) => void
  onFail: (error: string) => void
  onSelection?: () => void
}

export type TabHandle = {
  id: string
  loadURL: (url: string) => Promise<void>
  goBack: () => void
  goForward: () => void
  reload: () => void
  canGoBack: () => boolean
  canGoForward: () => boolean
  getURL: () => string
  getTitle: () => string
  readPage: () => Promise<unknown>
  readMemory?: () => Promise<unknown>
  readSelection?: () => Promise<unknown>
  setVisible: (visible: boolean) => void
  setBounds: (bounds: ViewportBounds) => void
  destroy: () => void
}

export type TabHost = {
  create: (id: string, events: TabHostEvents) => TabHandle
}
