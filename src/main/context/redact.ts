import { REDACTED } from '../../shared/context'
import type { PageFieldSnapshot } from '../../shared/context'

const SECRET_NAME = /(pass(word)?|passwd|secret|token|api[-_ ]?key|auth(orization)?|cookie|session)/i

export function isSecretField(field: Pick<PageFieldSnapshot, 'type' | 'name' | 'autocomplete'>): boolean {
  const type = field.type.toLowerCase()
  const autocomplete = field.autocomplete.toLowerCase()
  return (
    type === 'password' ||
    type === 'hidden' ||
    autocomplete.includes('password') ||
    autocomplete.includes('cc-') ||
    SECRET_NAME.test(field.name)
  )
}

// Removes exact known secrets, whatever their format.
export function scrubSecrets(text: string, secrets: readonly string[]): string {
  let result = text
  for (const secret of secrets) {
    if (!secret) {
      continue
    }
    const forms = new Set([secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1, -1)])
    for (const form of forms) {
      result = result.split(form).join(REDACTED)
    }
  }
  return result
}

export function redactSecrets(text: string): string {
  return text
    .replace(/\b(bearer\s+)[^\s]+/gi, `$1${REDACTED}`)
    .replace(/\b(?:sk|rk|api)[-_][a-z0-9-]{8,}\b/gi, REDACTED)
    .replace(
      /\b((?:api[_-]?key|access[_-]?token|secret|password|passwd)\s*[:=]\s*['"]?)[^\s'"]+/gi,
      `$1${REDACTED}`
    )
    .replace(/([?&](?:password|passwd|token|api[_-]?key|secret)=)[^&]+/gi, `$1${REDACTED}`)
}

export function redactFieldValue(field: PageFieldSnapshot): string {
  if (isSecretField(field)) {
    return field.value ? REDACTED : ''
  }
  return redactSecrets(field.value)
}

export function redactChromeValue(type: string, label: string, value: string): string {
  if (type.toLowerCase() === 'password' || SECRET_NAME.test(label) || SECRET_NAME.test(type)) {
    return value ? REDACTED : ''
  }
  return redactSecrets(value)
}
