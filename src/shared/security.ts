export const SECURE_WEB_PREFERENCES = {
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  webSecurity: true,
  allowRunningInsecureContent: false
} as const

export type WebPreferencesLike = {
  contextIsolation?: boolean
  nodeIntegration?: boolean
  sandbox?: boolean
  webSecurity?: boolean
  allowRunningInsecureContent?: boolean
}

export function assertSecureWebPreferences(prefs: WebPreferencesLike): void {
  if (prefs.contextIsolation !== true) {
    throw new Error('Renderer windows must enable contextIsolation.')
  }
  if (prefs.nodeIntegration !== false) {
    throw new Error('Renderer windows must disable nodeIntegration.')
  }
  if (prefs.sandbox !== true) {
    throw new Error('Renderer windows must enable sandbox.')
  }
  if (prefs.webSecurity !== true) {
    throw new Error('Renderer windows must enable webSecurity.')
  }
  if (prefs.allowRunningInsecureContent !== false) {
    throw new Error('Renderer windows must disable allowRunningInsecureContent.')
  }
}
