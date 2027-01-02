import { REDACTED } from '../../shared/context'
import { redactCodeSecrets } from '../context/code-redact'
import { redactSecrets, scrubSecrets } from '../context/redact'

const SEARCH_PARAMS = ['q', 'query', 'search', 'search_query', 'p', 'k']
const SEARCH_HOSTS = /(^|\.)(google|bing|duckduckgo|yahoo|brave|ecosia|startpage|kagi|youtube|amazon|github|wikipedia|reddit|stackoverflow)\./

function luhn(digits: string): boolean {
  let sum = 0
  for (let i = 0; i < digits.length; i += 1) {
    let n = Number(digits[digits.length - 1 - i])
    if (i % 2 === 1) {
      n *= 2
      if (n > 9) n -= 9
    }
    sum += n
  }
  return sum % 10 === 0
}

export function cleanText(text: string, secrets: readonly string[] = []): string {
  const plain = text.replace(/\r\n?|[\u0085\u2028\u2029\v\f]/g, '\n').replace(/(?![\n\t])[\p{Cc}\p{Cf}]/gu, '')
  return redactSecrets(redactCodeSecrets(scrubSecrets(plain, secrets)))
    .replace(/\b(?:\d[ -]?){12,18}\d\b/g, (match) => (luhn(match.replace(/\D/g, '')) ? REDACTED : match))
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, REDACTED)
    .replace(/\b((?:one[- ]time|verification|security|2fa|otp|auth(?:entication)?)\s+(?:code|pin|passcode)\s*(?:is|:)?\s*)[A-Z0-9-]{4,10}\b/gi, `$1${REDACTED}`)
}

export function oneLine(text: string, limit: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > limit ? `${flat.slice(0, Math.max(0, limit - 1)).trimEnd()}…` : flat
}

export function isTrackable(url: string): boolean {
  return /^https?:\/\//i.test(url)
}

export function siteOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return ''
  }
}

// Long opaque path segments are often reset links or session ids.
function looksOpaque(segment: string): boolean {
  return segment.length >= 24 && /^[A-Za-z0-9_=%.-]+$/.test(segment) && /\d/.test(segment) && /[A-Za-z]/.test(segment) && (segment.match(/[-_]/g)?.length ?? 0) < 3
}

// Keeps origin and path only. Query strings and fragments often carry tokens.
export function cleanUrl(url: string, secrets: readonly string[] = []): string {
  try {
    const parsed = new URL(url)
    const path = parsed.pathname
      .split('/')
      .map((segment) => (looksOpaque(segment) ? REDACTED : segment))
      .join('/')
    return oneLine(cleanText(`${parsed.origin}${path === '/' ? '' : path}`, secrets), 200)
  } catch {
    return ''
  }
}

export function searchQuery(url: string, secrets: readonly string[] = []): string {
  try {
    const parsed = new URL(url)
    if (!SEARCH_HOSTS.test(parsed.hostname) && !/search/i.test(parsed.pathname)) {
      return ''
    }
    for (const name of SEARCH_PARAMS) {
      const value = parsed.searchParams.get(name)?.trim()
      if (value) {
        return oneLine(cleanText(value, secrets), 150)
      }
    }
  } catch {
    // Not a URL.
  }
  return ''
}
