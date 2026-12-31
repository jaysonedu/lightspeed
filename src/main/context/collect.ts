import type { TabManager } from '../browser/tab-manager'
import type { AssistantContext, ContextRequest } from '../../shared/context'
import { buildAssistantContext, extractChromeContext, extractPageContext, failedPageContext } from './extract'
import { sanitizeChromeControl, sanitizePageSnapshot } from './sanitize'

export function readFailureMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '')
  if (/cross-origin|blocked a frame|origin/i.test(message)) {
    return 'The page could not be read because a cross-origin frame blocked access.'
  }
  if (/destroyed|no longer available|target closed/i.test(message)) {
    return 'The page is no longer available.'
  }
  return message || 'The page could not be read. It may be unavailable or restricted.'
}

export async function collectAssistantContext(
  manager: TabManager,
  request: ContextRequest
): Promise<AssistantContext> {
  const chromeSnapshot = request.chrome ? sanitizeChromeControl(request.chrome) : undefined
  const chrome = chromeSnapshot ? extractChromeContext(chromeSnapshot) : null

  if (!request.includePage) {
    return buildAssistantContext(null, chrome)
  }

  const active = manager.getActiveTab()
  if (!active) {
    return buildAssistantContext(failedPageContext('', '', 'No active tab is available.'), chrome)
  }

  try {
    const snapshot = sanitizePageSnapshot(await active.handle.readPage())
    if (!snapshot) {
      return buildAssistantContext(
        failedPageContext(active.snapshot.url, active.snapshot.title, 'The page returned an unreadable snapshot.'),
        chrome
      )
    }
    if (!snapshot.url) {
      snapshot.url = active.snapshot.url
    }
    if (!snapshot.title) {
      snapshot.title = active.snapshot.title
    }
    return buildAssistantContext(extractPageContext(snapshot), chrome)
  } catch (error) {
    return buildAssistantContext(
      failedPageContext(active.snapshot.url, active.snapshot.title, readFailureMessage(error)),
      chrome
    )
  }
}
