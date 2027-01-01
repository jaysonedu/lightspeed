import type { TabManager } from '../browser/tab-manager'
import {
  REDACTED,
  type AssistantContext,
  type ChromeControlSnapshot,
  type ContextRequest,
  type PageSnapshot
} from '../../shared/context'
import { buildAssistantContext, extractChromeContext, extractPageContext, failedPageContext } from './extract'
import { scrubSecrets } from './redact'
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

// Scrubbing happens before truncation so no partial secret survives.
function scrubPage(snapshot: PageSnapshot, secrets: readonly string[]): PageSnapshot {
  const scrub = (text: string): string => scrubSecrets(text, secrets)
  return {
    url: scrub(snapshot.url),
    title: scrub(snapshot.title),
    selectedText: scrub(snapshot.selectedText),
    visibleText: scrub(snapshot.visibleText),
    fields: snapshot.fields.map((field) => ({ ...field, name: scrub(field.name), value: scrub(field.value) }))
  }
}

function scrubControl(control: ChromeControlSnapshot, secrets: readonly string[]): ChromeControlSnapshot {
  const scrub = (text: string): string => scrubSecrets(text, secrets)
  const isKeyField = control.id === 'assistant-hosted-key' || control.id === 'hosted-key'
  const hide = (text: string): string => (isKeyField ? (text ? REDACTED : '') : scrub(text))
  return {
    id: scrub(control.id),
    label: scrub(control.label),
    role: scrub(control.role),
    type: isKeyField ? 'password' : control.type,
    value: hide(control.value),
    text: hide(control.text)
  }
}

export async function collectAssistantContext(
  manager: TabManager,
  request: ContextRequest,
  secrets: readonly string[] = []
): Promise<AssistantContext> {
  const chromeSnapshot = request.chrome ? sanitizeChromeControl(request.chrome) : undefined
  const chrome = chromeSnapshot ? extractChromeContext(scrubControl(chromeSnapshot, secrets)) : null

  if (!request.includePage) {
    return buildAssistantContext(null, chrome)
  }

  const active = manager.getActiveTab()
  if (!active) {
    return buildAssistantContext(failedPageContext('', '', 'No active tab is available.'), chrome)
  }

  const url = scrubSecrets(active.snapshot.url, secrets)
  const title = scrubSecrets(active.snapshot.title, secrets)

  try {
    const sanitized = sanitizePageSnapshot(await active.handle.readPage())
    if (!sanitized) {
      return buildAssistantContext(
        failedPageContext(url, title, 'The page returned an unreadable snapshot.'),
        chrome
      )
    }
    const snapshot = scrubPage(sanitized, secrets)
    if (!snapshot.url) {
      snapshot.url = url
    }
    if (!snapshot.title) {
      snapshot.title = title
    }
    return buildAssistantContext(extractPageContext(snapshot), chrome)
  } catch (error) {
    return buildAssistantContext(
      failedPageContext(url, title, scrubSecrets(readFailureMessage(error), secrets)),
      chrome
    )
  }
}
