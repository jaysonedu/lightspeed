import { HOME_URL, SEARCH_ORIGIN } from './browser'

const ALLOWED_SCHEMES = new Set(['http:', 'https:', 'lightspeed:'])
const BLOCKED_SCHEMES = new Set(['javascript:', 'data:', 'file:', 'blob:', 'vbscript:', 'about:'])

export type ResolvedNavigation =
  | { ok: true; url: string; kind: 'home' | 'url' | 'search' }
  | { ok: false; error: string }

function hasScheme(value: string): boolean {
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value)) {
    return true
  }

  const match = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(value)
  if (!match?.[1]) {
    return false
  }

  const scheme = `${match[1].toLowerCase()}:`
  return ALLOWED_SCHEMES.has(scheme) || BLOCKED_SCHEMES.has(scheme)
}

function looksLikeHost(value: string): boolean {
  if (value.includes(' ')) {
    return false
  }

  if (value === 'localhost' || value.startsWith('localhost:') || value.startsWith('localhost/')) {
    return true
  }

  if (/^\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:\/.*)?$/.test(value)) {
    return true
  }

  return /^[^\s/]+\.[^\s]+$/.test(value)
}

function withDefaultScheme(value: string): string {
  if (value === 'localhost' || value.startsWith('localhost:') || value.startsWith('localhost/')) {
    return `http://${value}`
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:\/.*)?$/.test(value)) {
    return `http://${value}`
  }
  return `https://${value}`
}

export function resolveNavigationInput(input: string): ResolvedNavigation {
  const trimmed = input.trim()
  if (trimmed.length === 0) {
    return { ok: true, url: HOME_URL, kind: 'home' }
  }

  if (hasScheme(trimmed)) {
    let parsed: URL
    try {
      parsed = new URL(trimmed)
    } catch {
      return { ok: false, error: 'The address is not a valid URL.' }
    }

    if (BLOCKED_SCHEMES.has(parsed.protocol) || !ALLOWED_SCHEMES.has(parsed.protocol)) {
      return { ok: false, error: `The ${parsed.protocol.replace(':', '')} scheme is not allowed.` }
    }

    if (parsed.protocol === 'lightspeed:' && parsed.hostname !== 'newtab') {
      return { ok: false, error: 'Unknown Lightspeed page.' }
    }

    return { ok: true, url: parsed.toString(), kind: parsed.protocol === 'lightspeed:' ? 'home' : 'url' }
  }

  if (looksLikeHost(trimmed)) {
    try {
      const parsed = new URL(withDefaultScheme(trimmed))
      return { ok: true, url: parsed.toString(), kind: 'url' }
    } catch {
      return { ok: false, error: 'The address is not a valid URL.' }
    }
  }

  const search = new URL(SEARCH_ORIGIN)
  search.searchParams.set('q', trimmed)
  return { ok: true, url: search.toString(), kind: 'search' }
}

export function displayUrl(url: string): string {
  if (!url || url === HOME_URL || url === `${HOME_URL}/`) {
    return ''
  }
  return url
}

export function titleFromUrl(url: string): string {
  if (!url || url === HOME_URL || url.startsWith(`${HOME_URL}`)) {
    return 'New Tab'
  }

  try {
    const parsed = new URL(url)
    return parsed.hostname || 'New Tab'
  } catch {
    return 'New Tab'
  }
}
