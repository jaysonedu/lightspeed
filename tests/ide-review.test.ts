/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest'
import { getIdeElements, renderIde } from '../src/renderer/src/ide'
import { cleanIpcError, getIdeReviewElements, ideFingerprint, renderIdeReview, reviewStatus, statusFromError } from '../src/renderer/src/ide-review'
import { IDE_CONTEXT_CHANGED, IDE_CONTEXT_GONE, IDE_CONTEXT_UNREVIEWED } from '../src/shared/context'
import { IDE_PROTOCOL, type IdePublicState } from '../src/shared/ide'

const state = (extra: Partial<IdePublicState> = {}): IdePublicState => ({
  status: 'connected',
  protocol: IDE_PROTOCOL,
  companionUrl: null,
  pairingToken: null,
  handshakeExpiresAt: null,
  sessionId: 's1',
  clientName: 'editor',
  error: null,
  ideContext: { workspace: 'w', file: 'f', selection: 's', notes: 'n' },
  lastSentAt: null,
  ...extra
})

describe('IDE review state', () => {
  it('tracks whether reviewed context is still current', () => {
    const seen = ideFingerprint(state())
    expect(reviewStatus(seen, ideFingerprint(state({ lastSentAt: 5 })))).toBe('fresh')
    expect(reviewStatus(seen, ideFingerprint(state({ sessionId: 's2' })))).toBe('changed')
    expect(reviewStatus(seen, ideFingerprint(state({ ideContext: { workspace: 'w', file: 'g', selection: 's', notes: 'n' } })))).toBe('changed')
    expect(reviewStatus(seen, ideFingerprint(state({ status: 'disconnected' })))).toBe('gone')
    expect(ideFingerprint(state({ ideContext: { workspace: '', file: '', selection: '', notes: '' } }))).toBeNull()
    expect(ideFingerprint(null)).toBeNull()
  })

  it('reads rejections from the main process', () => {
    const wrap = (message: string) => new Error(`Error invoking remote method 'assistant:send': Error: ${message}`)
    expect(statusFromError(wrap(IDE_CONTEXT_GONE))).toBe('gone')
    expect(statusFromError(wrap(IDE_CONTEXT_CHANGED))).toBe('changed')
    expect(statusFromError(wrap(IDE_CONTEXT_UNREVIEWED))).toBe('changed')
    expect(statusFromError(wrap('Enter a message before sending.'))).toBeNull()
    expect(cleanIpcError(wrap('Nope'), 'x')).toBe('Nope')
    expect(cleanIpcError(null, 'x')).toBe('x')
  })

  it('renders the review controls', () => {
    document.body.innerHTML = `<p id="assistant-context-notice"></p><div id="assistant-context-actions"></div>
      <button id="assistant-context-page"></button><button id="assistant-context-refresh"></button><pre id="assistant-context-preview"></pre>`
    const el = getIdeReviewElements()
    renderIdeReview(el, null)
    expect(el.actions.hidden && el.notice.hidden).toBe(true)
    renderIdeReview(el, { status: 'fresh', includePage: false })
    expect(el.togglePage.textContent).toBe('Add page context')
    expect(el.refresh.hidden).toBe(true)
    renderIdeReview(el, { status: 'fresh', includePage: true })
    expect(el.togglePage.textContent).toBe('Remove page context')
    renderIdeReview(el, { status: 'changed', includePage: true })
    expect(el.notice.textContent).toContain('changed')
    expect(el.refresh.hidden).toBe(false)
    expect(el.preview.classList.contains('stale')).toBe(true)
    renderIdeReview(el, { status: 'gone', includePage: false })
    expect(el.notice.textContent).toContain('no longer available')
    expect(el.refresh.hidden && el.togglePage.hidden).toBe(true)
    renderIdeReview(el, null)
    expect(el.preview.classList.contains('stale')).toBe(false)
  })

  it('offers the ask button only when context exists', () => {
    document.body.innerHTML = ['status', 'detail', 'token', 'context', 'connect', 'disconnect', 'send', 'ask'].map((id) => `<button id="ide-${id}"></button>`).join('')
    const el = getIdeElements()
    renderIde(el, state())
    expect(el.ask?.hidden).toBe(false)
    renderIde(el, state({ ideContext: null }))
    expect(el.ask?.hidden).toBe(true)
  })
})
