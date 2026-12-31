import type { ViewportBounds } from '../../shared/browser'
import { CHROME_METRICS } from '../../shared/chrome'

export function fallbackViewport(windowWidth: number, windowHeight: number): ViewportBounds {
  const top = CHROME_METRICS.tabStripHeight + CHROME_METRICS.toolbarHeight
  return {
    x: 0,
    y: top,
    width: Math.max(0, windowWidth - CHROME_METRICS.assistantRailWidth),
    height: Math.max(0, windowHeight - top - CHROME_METRICS.statusBarHeight)
  }
}

export function normalizeViewport(bounds: ViewportBounds, windowWidth: number, windowHeight: number): ViewportBounds {
  const x = Number.isFinite(bounds.x) ? Math.max(0, Math.round(bounds.x)) : 0
  const y = Number.isFinite(bounds.y) ? Math.max(0, Math.round(bounds.y)) : 0
  const width = Number.isFinite(bounds.width) ? Math.max(0, Math.round(bounds.width)) : 0
  const height = Number.isFinite(bounds.height) ? Math.max(0, Math.round(bounds.height)) : 0

  return {
    x: Math.min(x, Math.max(0, windowWidth)),
    y: Math.min(y, Math.max(0, windowHeight)),
    width: Math.min(width, Math.max(0, windowWidth - x)),
    height: Math.min(height, Math.max(0, windowHeight - y))
  }
}

export function isViewportBounds(value: unknown): value is ViewportBounds {
  if (!value || typeof value !== 'object') {
    return false
  }

  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.x === 'number' &&
    typeof candidate.y === 'number' &&
    typeof candidate.width === 'number' &&
    typeof candidate.height === 'number'
  )
}
