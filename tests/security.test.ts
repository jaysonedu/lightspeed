import { describe, expect, it } from 'vitest'
import {
  SECURE_WEB_PREFERENCES,
  assertSecureWebPreferences
} from '../src/shared/security'

describe('secure web preferences', () => {
  it('locks the renderer away from Node and insecure content', () => {
    expect(SECURE_WEB_PREFERENCES).toEqual({
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false
    })
  })

  it('accepts the shipped defaults', () => {
    expect(() => assertSecureWebPreferences(SECURE_WEB_PREFERENCES)).not.toThrow()
  })

  it('rejects a window that turns Node integration on', () => {
    expect(() =>
      assertSecureWebPreferences({
        ...SECURE_WEB_PREFERENCES,
        nodeIntegration: true
      })
    ).toThrow(/nodeIntegration/)
  })

  it('rejects a window that drops isolation, sandbox, or web security', () => {
    expect(() => assertSecureWebPreferences({ ...SECURE_WEB_PREFERENCES, contextIsolation: false })).toThrow(
      /contextIsolation/
    )
    expect(() => assertSecureWebPreferences({ ...SECURE_WEB_PREFERENCES, sandbox: false })).toThrow(/sandbox/)
    expect(() => assertSecureWebPreferences({ ...SECURE_WEB_PREFERENCES, webSecurity: false })).toThrow(/webSecurity/)
    expect(() =>
      assertSecureWebPreferences({ ...SECURE_WEB_PREFERENCES, allowRunningInsecureContent: true })
    ).toThrow(/allowRunningInsecureContent/)
  })
})
