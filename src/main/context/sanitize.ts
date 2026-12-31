import type { ChromeControlSnapshot, PageFieldSnapshot, PageSnapshot } from '../../shared/context'

function asString(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value)
}

function sanitizeField(value: unknown): PageFieldSnapshot | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const field = value as Record<string, unknown>
  return {
    type: asString(field.type),
    name: asString(field.name),
    value: asString(field.value),
    autocomplete: asString(field.autocomplete)
  }
}

export function sanitizePageSnapshot(value: unknown): PageSnapshot | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const snapshot = value as Record<string, unknown>
  const fields = Array.isArray(snapshot.fields)
    ? snapshot.fields.map(sanitizeField).filter((field): field is PageFieldSnapshot => field !== null)
    : []

  return {
    url: asString(snapshot.url),
    title: asString(snapshot.title),
    selectedText: asString(snapshot.selectedText),
    visibleText: asString(snapshot.visibleText),
    fields
  }
}

export function sanitizeChromeControl(value: unknown): ChromeControlSnapshot | undefined {
  if (!value || typeof value !== 'object') {
    return undefined
  }
  const control = value as Record<string, unknown>
  const id = asString(control.id).trim()
  const label = asString(control.label).trim()
  if (!id && !label) {
    return undefined
  }
  return {
    id: id || label,
    label: label || id,
    role: asString(control.role),
    type: asString(control.type),
    value: asString(control.value),
    text: asString(control.text)
  }
}
