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
})
