import type { ViewportBounds } from '../../shared/browser'
import { isViewportBounds } from './layout'

export function readTabId(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error('A tab id is required.')
  }
  return value
}

export function readOptionalUrl(value: unknown): string | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'string') {
    throw new Error('The tab address must be a string.')
  }
  return value
}

export function readNavigateInput(value: unknown): { tabId: string; input: string } {
  if (!value || typeof value !== 'object') {
    throw new Error('Navigation requires a tab id and address.')
  }

  const payload = value as Record<string, unknown>
  if (typeof payload.input !== 'string') {
    throw new Error('The address must be a string.')
  }

  return {
    tabId: readTabId(payload.tabId),
    input: payload.input
  }
}

export function readViewport(value: unknown): ViewportBounds {
  if (!isViewportBounds(value)) {
    throw new Error('The page viewport is invalid.')
  }
  return value
}
