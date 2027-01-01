import type { ChromeControlSnapshot } from '../../shared/context'

export function findAskTarget(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof HTMLElement)) {
    return null
  }
  const control = target.closest('[data-ask]')
  return control instanceof HTMLElement ? control : null
}

export function snapshotChromeControl(element: HTMLElement): ChromeControlSnapshot {
  const field =
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement
      ? element
      : null

  const label =
    element.dataset.askLabel ||
    element.getAttribute('aria-label') ||
    element.getAttribute('title') ||
    element.textContent?.trim() ||
    element.id ||
    'Control'

  return {
    id: element.id || element.dataset.tabId || element.dataset.ask || label,
    label,
    role: element.getAttribute('role') || element.tagName.toLowerCase(),
    type: field
      ? field.getAttribute('type') || (field instanceof HTMLInputElement ? 'text' : field.tagName.toLowerCase())
      : element.tagName.toLowerCase(),
    // Password values never leave the chrome.
    value: field instanceof HTMLInputElement && field.type === 'password'
      ? (field.value ? '[redacted]' : '')
      : field ? field.value : '',
    text: element.textContent?.trim() || ''
  }
}
