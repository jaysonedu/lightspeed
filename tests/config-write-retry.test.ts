import type * as Fs from 'node:fs'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AssistantConfigStore, configPath, defaultConfig, loadConfig, saveConfig, updateConfig } from '../src/main/assistant/config'
import type { SecretStorage } from '../src/main/assistant/secret-storage'

const faults = vi.hoisted(() => ({
  rename: { code: '', left: 0, calls: 0 },
  read: { code: '', left: 0, calls: 0 },
  write: { code: '', left: 0, calls: 0 }
}))

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof Fs>()
  const faulty =
    <A extends unknown[], R>(fault: { code: string; left: number; calls: number }, real: (...args: A) => R) =>
    (...args: A): R => {
      fault.calls += 1
      if (fault.left > 0) {
        fault.left -= 1
        throw Object.assign(new Error(`${fault.code}: simulated`), { code: fault.code })
      }
      return real(...args)
    }
  return {
    ...actual,
    renameSync: faulty(faults.rename, actual.renameSync),
    readFileSync: faulty(faults.read, actual.readFileSync),
    writeFileSync: faulty(faults.write, actual.writeFileSync)
  }
})

const fail = (op: keyof typeof faults, code: string, times = Infinity): void => {
  Object.assign(faults[op], { code, left: times, calls: 0 })
}
const heal = (): void => {
  for (const op of ['rename', 'read', 'write'] as const) fail(op, '', 0)
}

const secrets = (rotate = false): SecretStorage => ({
  isAvailable: async () => true,
  encrypt: async (plain) => `${rotate ? 'new' : 'enc'}:${plain}`,
  decrypt: async (value) => ({ value: value.split(':')[1] ?? '', rotate })
})
const withKey = (key = 'first') => updateConfig(defaultConfig(), { provider: 'hosted', hostedApiKey: key })

let dir: string
let pauses: ReturnType<typeof vi.spyOn>
const stored = () => JSON.parse(readFileSync(configPath(dir), 'utf8')) as Record<string, string>

beforeEach(() => {
  heal()
  dir = mkdtempSync(join(tmpdir(), 'lightspeed-retry-'))
  pauses = vi.spyOn(Atomics, 'wait').mockReturnValue('timed-out')
})
afterEach(() => {
  heal()
  vi.restoreAllMocks()
  rmSync(dir, { recursive: true, force: true })
})

describe('transient settings file errors', () => {
  it.each(['EPERM', 'EACCES', 'EBUSY'])('retries a rename that fails with %s', async (code) => {
    const store = new AssistantConfigStore(dir, secrets(), {})
    const saved = await store.save(withKey(), { hostedApiKey: 'first' })
    fail('rename', code, 2)
    await store.save(updateConfig(saved, { model: 'other' }), { model: 'other' })
    expect(faults.rename.calls).toBe(3)
    expect(stored()).toMatchObject({ model: 'other', hostedApiKeyEncrypted: 'enc:first' })
    expect(readdirSync(dir)).toEqual(['assistant.json'])
  })

  it('retries transient write and read errors', async () => {
    fail('write', 'EBUSY', 1)
    await new AssistantConfigStore(dir, secrets(), {}).save(withKey(), { hostedApiKey: 'first' })
    fail('read', 'EBUSY', 1)
    expect((await new AssistantConfigStore(dir, secrets(), {}).load()).hostedApiKey).toBe('first')
  })

  it('gives up after a bounded wait and reports the code', () => {
    saveConfig(dir, defaultConfig())
    fail('rename', 'EPERM')
    expect(() => saveConfig(dir, withKey())).toThrow('Assistant settings could not be saved (EPERM).')
    expect(faults.rename.calls).toBe(7)
    const waited = pauses.mock.calls.reduce((sum: number, call: unknown[]) => sum + Number(call[3]), 0)
    expect(waited).toBeLessThan(1000)
    expect(readdirSync(dir)).toEqual(['assistant.json'])
    expect(loadConfig(dir, {}).provider).toBe('local')
  })

  it('does not retry other errors or a missing file', () => {
    expect(loadConfig(dir, {}).provider).toBe('local')
    fail('rename', 'ENOSPC')
    expect(() => saveConfig(dir, defaultConfig())).toThrow('(ENOSPC)')
    expect(faults.rename.calls).toBe(1)
    expect(pauses).not.toHaveBeenCalled()
  })

  it.each([{ clearHostedKey: true }, { hostedApiKey: 'second' }])('keeps the saved key after a failed update %o', async (update) => {
    const store = new AssistantConfigStore(dir, secrets(), {})
    const saved = await store.save(withKey(), { hostedApiKey: 'first' })
    fail('rename', 'EPERM')
    await expect(store.save(updateConfig(saved, update), update)).rejects.toThrow('could not be saved')
    heal()
    await store.save(updateConfig(saved, { model: 'other' }), { model: 'other' })
    expect(stored().hostedApiKeyEncrypted).toBe('enc:first')
  })

  it('keeps the old ciphertext when rotation cannot be written', async () => {
    await new AssistantConfigStore(dir, secrets(), {}).save(withKey(), { hostedApiKey: 'first' })
    fail('rename', 'EPERM')
    expect((await new AssistantConfigStore(dir, secrets(true), {}).load()).hostedApiKey).toBe('first')
    expect(stored().hostedApiKeyEncrypted).toBe('enc:first')
  })

  it('still removes a plain-text key that cannot be replaced', async () => {
    writeFileSync(configPath(dir), JSON.stringify({ hostedApiKey: 'legacy' }))
    fail('rename', 'EPERM')
    expect((await new AssistantConfigStore(dir, secrets(), {}).load()).hostedApiKey).toBe('legacy')
    expect(readdirSync(dir)).toEqual([])
  })
})
