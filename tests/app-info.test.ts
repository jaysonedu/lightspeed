import { describe, expect, it } from 'vitest'
import { APP_ID, APP_NAME, APP_VERSION, getAppInfo } from '../src/shared/app-info'

describe('app info', () => {
  it('exposes a stable product identity', () => {
    expect(APP_NAME).toBe('Lightspeed')
    expect(APP_ID).toBe('com.jaysonedu.lightspeed')
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
  })

  it('returns the same identity through getAppInfo', () => {
    expect(getAppInfo()).toEqual({
      id: APP_ID,
      name: APP_NAME,
      version: APP_VERSION
    })
  })
})
