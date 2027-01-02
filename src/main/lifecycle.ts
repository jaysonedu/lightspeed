type WindowLike = { isDestroyed: () => boolean; isMinimized: () => boolean; restore: () => void; show: () => void; focus: () => void }
type AppLike = {
  requestSingleInstanceLock: () => boolean
  on: (event: 'second-instance', listener: () => void) => unknown
  quit: () => void
  relaunch: () => void
  exit: (code: number) => void
}

// Two instances on one profile fight over Chromium's caches, so a second
// launch hands over to the first and exits.
export function claimSingleInstance(app: AppLike, windows: () => WindowLike[], reopen: () => void): boolean {
  if (!app.requestSingleInstanceLock()) {
    app.exit(0)
    return false
  }
  app.on('second-instance', () => {
    const window = windows().find((item) => !item.isDestroyed())
    if (!window) {
      reopen()
      return
    }
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  })
  return true
}

// Makes sure a closed app does not linger and keep holding the profile.
export function quitWithDeadline(app: AppLike, ms = 5000): () => void {
  setTimeout(() => app.exit(0), ms).unref?.()
  app.quit()
  let again = false
  // A launch that arrives during shutdown is honored once this process is gone.
  return () => {
    if (again) return
    again = true
    app.relaunch()
  }
}

type ShowableWindow = {
  isDestroyed: () => boolean
  isVisible: () => boolean
  show: () => void
  once: (event: 'ready-to-show', listener: () => void) => unknown
  webContents: { once: (event: 'did-finish-load', listener: () => void) => unknown }
}

// Chromium sometimes never reports the first paint for a hidden window, which
// would leave the app running invisibly. Showing after load covers that.
export function showWhenReady(window: ShowableWindow, fallbackMs = 1500): void {
  let shown = false
  const show = (): void => {
    if (shown || window.isDestroyed()) return
    shown = true
    if (!window.isVisible()) window.show()
  }
  window.once('ready-to-show', show)
  window.webContents.once('did-finish-load', () => {
    setTimeout(show, fallbackMs).unref?.()
  })
}
