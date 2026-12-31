import { describe, expect, it } from 'vitest'
import { HOME_URL } from '../src/shared/browser'
import { displayUrl, resolveNavigationInput, titleFromUrl } from '../src/shared/url'

describe('URL handling', () => {
  it('opens the home page for an empty address', () => {
    expect(resolveNavigationInput('   ')).toEqual({ ok: true, url: HOME_URL, kind: 'home' })
  })

  it('keeps an explicit https URL', () => {
    expect(resolveNavigationInput('https://example.com/docs')).toEqual({
      ok: true,
      url: 'https://example.com/docs',
      kind: 'url'
    })
  })

  it('adds https to a bare hostname', () => {
    expect(resolveNavigationInput('example.com')).toEqual({
      ok: true,
      url: 'https://example.com/',
      kind: 'url'
    })
  })

  it('uses http for localhost and loopback addresses', () => {
    expect(resolveNavigationInput('localhost:5173')).toMatchObject({
      ok: true,
      url: 'http://localhost:5173/',
      kind: 'url'
    })
    expect(resolveNavigationInput('localhost')).toMatchObject({
      ok: true,
      url: 'http://localhost/',
      kind: 'url'
    })
    expect(resolveNavigationInput('127.0.0.1:8080/health')).toMatchObject({
      ok: true,
      url: 'http://127.0.0.1:8080/health',
      kind: 'url'
    })
  })

  it('turns a plain query into a search URL', () => {
    const result = resolveNavigationInput('electron webcontentsview')
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.kind).toBe('search')
      expect(result.url).toContain('https://duckduckgo.com/')
      expect(result.url).toContain('q=electron+webcontentsview')
    }
  })

  it('rejects dangerous schemes', () => {
    expect(resolveNavigationInput('javascript:alert(1)')).toMatchObject({ ok: false })
    expect(resolveNavigationInput('file:///C:/Windows/notepad.exe')).toMatchObject({ ok: false })
    expect(resolveNavigationInput('data:text/html,hi')).toMatchObject({ ok: false })
    expect(resolveNavigationInput('blob:https://example.com/1')).toMatchObject({ ok: false })
    expect(resolveNavigationInput('about:blank')).toMatchObject({ ok: false })
    expect(resolveNavigationInput('vbscript:msgbox(1)')).toMatchObject({ ok: false })
  })

  it('accepts the home page scheme and an explicit http URL', () => {
    expect(resolveNavigationInput('lightspeed://newtab')).toMatchObject({ ok: true, kind: 'home' })
    expect(resolveNavigationInput('http://example.com/a')).toEqual({
      ok: true,
      url: 'http://example.com/a',
      kind: 'url'
    })
  })

  it('rejects unknown Lightspeed pages and malformed URLs', () => {
    expect(resolveNavigationInput('lightspeed://settings')).toEqual({
      ok: false,
      error: 'Unknown Lightspeed page.'
    })
    expect(resolveNavigationInput('https://')).toMatchObject({ ok: false })
  })

  it('hides the home URL in the address bar', () => {
    expect(displayUrl(HOME_URL)).toBe('')
    expect(displayUrl('https://example.com/')).toBe('https://example.com/')
  })

  it('derives a fallback title from the URL', () => {
    expect(titleFromUrl(HOME_URL)).toBe('New Tab')
    expect(titleFromUrl('https://docs.example.com/a')).toBe('docs.example.com')
    expect(titleFromUrl('not a url')).toBe('New Tab')
    expect(displayUrl('')).toBe('')
  })
})
