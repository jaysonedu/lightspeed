import { describe, expect, it } from 'vitest'
import { IPC_CHANNELS } from '../src/shared/ipc'

describe('ipc channels', () => {
  it('keeps channel names unique', () => {
    const names = Object.values(IPC_CHANNELS)
    expect(new Set(names).size).toBe(names.length)
  })

  it('exposes the app info channel used by the preload bridge', () => {
    expect(IPC_CHANNELS.getAppInfo).toBe('app:get-info')
  })

  it('exposes tab and navigation channels', () => {
    expect(IPC_CHANNELS.createTab).toBe('browser:create-tab')
    expect(IPC_CHANNELS.navigate).toBe('browser:navigate')
    expect(IPC_CHANNELS.goBack).toBe('browser:go-back')
    expect(IPC_CHANNELS.goForward).toBe('browser:go-forward')
    expect(IPC_CHANNELS.reload).toBe('browser:reload')
    expect(IPC_CHANNELS.setViewport).toBe('browser:set-viewport')
    expect(IPC_CHANNELS.browserState).toBe('browser:state')
  })
})
