import { afterEach, describe, expect, it, vi } from 'vitest'
import { claimSingleInstance, quitWithDeadline, showWhenReady } from '../src/main/lifecycle'

function fakeApp(locked: boolean) {
  const app = {
    fire: () => {},
    requestSingleInstanceLock: () => locked,
    on: (_event: 'second-instance', listener: () => void) => (app.fire = listener),
    quit: vi.fn(),
    relaunch: vi.fn(),
    exit: vi.fn()
  }
  return app
}

afterEach(() => vi.useRealTimers())

describe('app lifecycle', () => {
  it('exits when another instance holds the profile', () => {
    const app = fakeApp(false)
    expect(claimSingleInstance(app, () => [], vi.fn())).toBe(false)
    expect(app.exit).toHaveBeenCalledWith(0)
  })

  it('focuses the existing window on a second launch', () => {
    const app = fakeApp(true)
    const window = { isDestroyed: () => false, isMinimized: () => true, restore: vi.fn(), show: vi.fn(), focus: vi.fn() }
    const reopen = vi.fn()
    let windows = [window]
    expect(claimSingleInstance(app, () => windows, reopen)).toBe(true)
    app.fire()
    expect(window.restore).toHaveBeenCalled()
    expect(window.focus).toHaveBeenCalled()
    windows = []
    app.fire()
    expect(reopen).toHaveBeenCalled()
  })

  it('forces exit if quitting stalls', () => {
    vi.useFakeTimers()
    const app = fakeApp(true)
    const again = quitWithDeadline(app, 100)
    again()
    again()
    expect(app.relaunch).toHaveBeenCalledTimes(1)
    expect(app.quit).toHaveBeenCalled()
    expect(app.exit).not.toHaveBeenCalled()
    vi.advanceTimersByTime(100)
    expect(app.exit).toHaveBeenCalledWith(0)
  })
})

describe('showing the main window', () => {
  function fakeWindow() {
    const on: Record<string, () => void> = {}
    const once = (event: string, listener: () => void) => (on[event] = listener)
    return { on, once, webContents: { once }, isDestroyed: () => false, isVisible: () => false, show: vi.fn() }
  }

  it('shows once on first paint', () => {
    vi.useFakeTimers()
    const window = fakeWindow()
    showWhenReady(window, 100)
    window.on['ready-to-show']!()
    window.on['did-finish-load']!()
    vi.advanceTimersByTime(100)
    expect(window.show).toHaveBeenCalledTimes(1)
  })

  it('shows after load when first paint is never reported', () => {
    vi.useFakeTimers()
    const window = fakeWindow()
    showWhenReady(window, 100)
    window.on['did-finish-load']!()
    expect(window.show).not.toHaveBeenCalled()
    vi.advanceTimersByTime(100)
    expect(window.show).toHaveBeenCalledTimes(1)
  })
})
