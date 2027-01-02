import { afterEach, describe, expect, it, vi } from 'vitest'
import { claimSingleInstance, quitWithDeadline } from '../src/main/lifecycle'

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
