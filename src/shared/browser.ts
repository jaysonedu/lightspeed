export const HOME_URL = 'lightspeed://newtab'
export const SEARCH_ORIGIN = 'https://duckduckgo.com/'

export type ViewportBounds = {
  x: number
  y: number
  width: number
  height: number
}

export type TabSnapshot = {
  id: string
  url: string
  title: string
  isLoading: boolean
  canGoBack: boolean
  canGoForward: boolean
  error: string | null
}

export type BrowserSnapshot = {
  tabs: TabSnapshot[]
  activeTabId: string | null
}

export type NavigationOk = {
  ok: true
  snapshot: BrowserSnapshot
}

export type NavigationErr = {
  ok: false
  error: string
  snapshot: BrowserSnapshot
}

export type BrowserResult = NavigationOk | NavigationErr
