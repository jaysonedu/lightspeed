import { describe, expect, it } from 'vitest'
import { CONTEXT_LIMITS, REDACTED } from '../src/shared/context'
import {
  buildAssistantContext,
  extractChromeContext,
  extractPageContext,
  failedPageContext,
  formatContextForPrompt
} from '../src/main/context/extract'
import { isSecretField, redactChromeValue, redactSecrets } from '../src/main/context/redact'

describe('context extraction', () => {
  it('keeps title, URL, selection, and visible text', () => {
    const page = extractPageContext({
      url: 'https://example.com/docs',
      title: 'Docs',
      selectedText: 'highlighted sentence',
      visibleText: 'Welcome to the docs',
      fields: []
    })

    expect(page).toMatchObject({
      url: 'https://example.com/docs',
      title: 'Docs',
      selectedText: 'highlighted sentence',
      visibleText: 'Welcome to the docs',
      empty: false,
      truncated: false,
      error: null
    })
  })

  it('marks a page with no readable text as empty', () => {
    const page = extractPageContext({
      url: 'lightspeed://newtab',
      title: 'New Tab',
      selectedText: '',
      visibleText: '   ',
      fields: []
    })

    expect(page.empty).toBe(true)
    expect(page.visibleText).toBe('')
    const preview = buildAssistantContext(page, null).preview
    expect(preview).toContain('The page has no visible text.')
    expect(preview).toContain('lightspeed://newtab')
  })

  it('truncates oversized selection, visible text, and the preview', () => {
    const page = extractPageContext({
      url: 'https://example.com/',
      title: 'Long page',
      selectedText: 's'.repeat(CONTEXT_LIMITS.selectedText + 50),
      visibleText: 'v'.repeat(CONTEXT_LIMITS.visibleText + 80),
      fields: []
    })

    expect(page.selectedText.length).toBe(CONTEXT_LIMITS.selectedText)
    expect(page.visibleText.length).toBe(CONTEXT_LIMITS.visibleText)
    expect(page.truncated).toBe(true)
    expect(page.selectedText.endsWith('…')).toBe(true)

    const preview = buildAssistantContext(page, null).preview
    expect(preview.length).toBeLessThanOrEqual(CONTEXT_LIMITS.total)
  })

  it('describes a chrome control in the preview', () => {
    const chrome = extractChromeContext({
      id: 'address-input',
      label: 'Address bar',
      role: 'textbox',
      type: 'text',
      value: 'https://example.com/',
      text: ''
    })
    const preview = buildAssistantContext(null, chrome).preview
    expect(preview).toContain('Chrome control')
    expect(preview).toContain('Address bar')
    expect(preview).toContain('https://example.com/')
  })
})

describe('context redaction', () => {
  it('redacts password fields and secret-looking values', () => {
    const page = extractPageContext({
      url: 'https://example.com/login?password=hunter2&next=/home',
      title: 'Sign in',
      selectedText: 'password: hunter2',
      visibleText: 'Authorization: Bearer abc.def.ghi and key sk-live-12345678',
      fields: [
        { type: 'password', name: 'password', value: 'hunter2', autocomplete: 'current-password' },
        { type: 'text', name: 'username', value: 'ada', autocomplete: 'username' },
        { type: 'hidden', name: 'csrf', value: 'csrf-secret', autocomplete: '' },
        { type: 'text', name: 'api_key', value: 'tok_123', autocomplete: '' }
      ]
    })

    expect(page.url).toContain(REDACTED)
    expect(page.url).not.toContain('hunter2')
    expect(page.selectedText).toContain(REDACTED)
    expect(page.selectedText).not.toContain('hunter2')
    expect(page.visibleText).toContain(REDACTED)
    expect(page.visibleText).not.toContain('abc.def.ghi')
    expect(page.visibleText).not.toContain('sk-live-12345678')
    expect(page.visibleText).toContain('username: ada')
    expect(page.visibleText).not.toContain('csrf-secret')
    expect(page.visibleText).not.toContain('tok_123')
  })

  it('redacts a password chrome control and keeps ordinary labels', () => {
    expect(redactChromeValue('password', 'Hosted API key', 'sk-secret-value')).toBe(REDACTED)
    expect(redactChromeValue('text', 'Address bar', 'https://example.com/?token=abcd')).toContain(REDACTED)
    expect(isSecretField({ type: 'password', name: 'pw', autocomplete: '' })).toBe(true)
    expect(redactSecrets('plain text')).toBe('plain text')
  })

  it('keeps a failed page read out of the prompt as raw page text', () => {
    const page = failedPageContext(
      'https://blocked.example/',
      'Blocked',
      'The page could not be read because a cross-origin frame blocked access.'
    )
    const context = buildAssistantContext(page, null)
    expect(context.preview).toContain('cross-origin')
    expect(context.preview).not.toContain('Visible text:')
    expect(formatContextForPrompt(context)).toContain('Secrets have been redacted.')
  })
})
