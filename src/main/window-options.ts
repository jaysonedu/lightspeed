import type { BrowserWindowConstructorOptions } from 'electron'
import { APP_NAME } from '../shared/app-info'
import { DEFAULT_WINDOW_SIZE } from '../shared/chrome'
import { SECURE_WEB_PREFERENCES, assertSecureWebPreferences } from '../shared/security'

export function createMainWindowOptions(preloadPath: string): BrowserWindowConstructorOptions {
  const webPreferences = {
    ...SECURE_WEB_PREFERENCES,
    preload: preloadPath
  }

  assertSecureWebPreferences(webPreferences)

  return {
    width: DEFAULT_WINDOW_SIZE.width,
    height: DEFAULT_WINDOW_SIZE.height,
    minWidth: DEFAULT_WINDOW_SIZE.minWidth,
    minHeight: DEFAULT_WINDOW_SIZE.minHeight,
    title: APP_NAME,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#0f1419',
    webPreferences
  }
}
