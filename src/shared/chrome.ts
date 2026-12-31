export const CHROME_REGIONS = {
  toolbar: 'toolbar',
  tabStrip: 'tab-strip',
  addressBar: 'address-bar',
  pageSurface: 'page-surface',
  assistantRail: 'assistant-rail',
  statusBar: 'status-bar'
} as const

export type ChromeRegion = (typeof CHROME_REGIONS)[keyof typeof CHROME_REGIONS]

export const DEFAULT_WINDOW_SIZE = {
  width: 1280,
  height: 840,
  minWidth: 960,
  minHeight: 640
} as const

export const CHROME_METRICS = {
  tabStripHeight: 40,
  toolbarHeight: 48,
  statusBarHeight: 28,
  assistantRailWidth: 320
} as const
