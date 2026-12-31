import { describe, expect, it } from 'vitest'
import {
  isLoopbackOrigin,
  parseJsonBody,
  readBearerToken,
  readHandshakeBody,
  readIdeContext
} from '../src/main/ide/protocol'
import { tokensMatch } from '../src/main/ide/tokens'
import { COMPANION_HTML, COMPANION_JS } from '../src/main/ide/companion-page'

describe('IDE protocol helpers', () => {
  it('reads a bearer token and ignores other authorization schemes', () => {
    expect(readBearerToken('Bearer session-token')).toBe('session-token')
    expect(readBearerToken('Basic abc')).toBe('')
    expect(readBearerToken(undefined)).toBe('')
  })

  it('rejects empty, array, and invalid JSON bodies', () => {
    expect(() => parseJsonBody('')).toThrow(/JSON/)
    expect(() => parseJsonBody('[]')).toThrow(/JSON object/)
    expect(() => parseJsonBody('{')).toThrow(/JSON/)
    expect(parseJsonBody('{"token":"abc"}')).toEqual({ token: 'abc' })
  })

  it('defaults handshake fields and clips IDE context', () => {
    expect(readHandshakeBody({})).toEqual({ protocol: '', token: '', client: 'ide' })
    const context = readIdeContext({
      workspace: '  lightspeed  ',
      file: 'a'.repeat(520),
      selection: 12,
      notes: 'ok'
    })
    expect(context.workspace).toBe('lightspeed')
    expect(context.file.endsWith('…')).toBe(true)
    expect(context.selection).toBe('')
  })

  it('accepts only loopback origins', () => {
    expect(isLoopbackOrigin(undefined)).toBe(true)
    expect(isLoopbackOrigin('http://127.0.0.1:4173')).toBe(true)
    expect(isLoopbackOrigin('http://localhost:3000')).toBe(true)
    expect(isLoopbackOrigin('https://evil.example')).toBe(false)
    expect(isLoopbackOrigin('not-a-url')).toBe(false)
  })

  it('compares tokens without accepting a different length', () => {
    expect(tokensMatch('abcd', 'abcd')).toBe(true)
    expect(tokensMatch('abcd', 'abce')).toBe(false)
    expect(tokensMatch('abcd', 'abc')).toBe(false)
  })

  it('ships a companion page that talks to the documented routes', () => {
    expect(COMPANION_HTML).toContain('Lightspeed IDE Bridge')
    expect(COMPANION_HTML).toContain('/ide.js')
    expect(COMPANION_JS).toContain('/v1/handshake')
    expect(COMPANION_JS).toContain('/v1/ide-context')
    expect(COMPANION_JS).toContain('lightspeed-ide/1')
    expect(COMPANION_HTML).not.toMatch(/sk-|api[_-]?key\s*[:=]/i)
  })
})
