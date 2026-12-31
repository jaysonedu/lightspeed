import { describe, expect, it } from 'vitest'
import { APP_NAME } from '../src/shared/app-info'
import { DEFAULT_WINDOW_SIZE } from '../src/shared/chrome'
import { SECURE_WEB_PREFERENCES } from '../src/shared/security'
import { createMainWindowOptions } from '../src/main/window-options'

describe('main window options', () => {
  it('builds a titled shell window with secure preload settings', () => {
    const preloadPath = 'C:/lightspeed/out/preload/index.js'
    const options = createMainWindowOptions(preloadPath)

    expect(options.title).toBe(APP_NAME)
    expect(options.width).toBe(DEFAULT_WINDOW_SIZE.width)
    expect(options.height).toBe(DEFAULT_WINDOW_SIZE.height)
    expect(options.minWidth).toBe(DEFAULT_WINDOW_SIZE.minWidth)
    expect(options.minHeight).toBe(DEFAULT_WINDOW_SIZE.minHeight)
    expect(options.show).toBe(false)
    expect(options.webPreferences).toMatchObject({
      ...SECURE_WEB_PREFERENCES,
      preload: preloadPath
    })
  })
})
