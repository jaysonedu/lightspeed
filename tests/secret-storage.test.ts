import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChatSession } from '../src/main/assistant/chat-session'
import { AssistantConfigStore, configPath, defaultConfig, saveConfig, updateConfig } from '../src/main/assistant/config'
import { createSecretStorage, type SafeStorageLike } from '../src/main/assistant/secret-storage'
import { TabManager } from '../src/main/browser/tab-manager'
import { collectAssistantContext } from '../src/main/context/collect'
import { buildAssistantContext, extractPageContext } from '../src/main/context/extract'
import { scrubSecrets } from '../src/main/context/redact'
import { CONTEXT_LIMITS } from '../src/shared/context'
import { FakeProvider } from './helpers/fake-provider'
import { FakeTabHost } from './helpers/fake-tab-host'

// Deliberately matches none of the pattern-based redaction rules.
const KEY = 'plainlooking-9f8e7d6c'

function fakeSafe(options: { available?: boolean; backend?: string; prefix?: string; rotate?: boolean } = {}) {
  const flip = (data: Buffer): Buffer => Buffer.from(data.map((byte) => byte ^ 0x5a))
  const safe: SafeStorageLike = {
    isAsyncEncryptionAvailable: async () => options.available ?? true,
    getSelectedStorageBackend: () => options.backend ?? 'gnome_libsecret',
    encryptStringAsync: async (plain) => Buffer.concat([Buffer.from(options.prefix ?? 'v11'), flip(Buffer.from(plain))]),
    decryptStringAsync: async (data) => {
      if (data.subarray(0, 1).toString() !== 'v') {
        throw new Error('bad ciphertext')
      }
      return { result: flip(data.subarray(3)).toString(), shouldReEncrypt: options.rotate ?? false }
    }
  }
  return safe
}

const secure = () => createSecretStorage(fakeSafe(), 'win32')
const unavailable = () => createSecretStorage(fakeSafe({ available: false }), 'win32')
const tempDir = () => mkdtempSync(join(tmpdir(), 'lightspeed-secrets-'))
const raw = (dir: string) => readFileSync(configPath(dir), 'utf8')
const stored = (dir: string) => JSON.parse(raw(dir)) as Record<string, string>

function expectNoPlainKey(dir: string): void {
  for (const file of readdirSync(dir)) {
    const content = readFileSync(join(dir, file), 'utf8')
    expect(content).not.toContain(KEY)
    expect(content).not.toContain(Buffer.from(KEY).toString('base64'))
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('secret storage', () => {
  it('round-trips a value without exposing it', async () => {
    const storage = secure()
    const encrypted = await storage.encrypt(KEY)
    expect(Buffer.from(encrypted, 'base64').toString('latin1')).not.toContain(KEY)
    await expect(storage.decrypt(encrypted)).resolves.toEqual({ value: KEY, rotate: false })
  })

  it('is unavailable when safeStorage says so or throws', async () => {
    await expect(unavailable().isAvailable()).resolves.toBe(false)
    await expect(unavailable().encrypt(KEY)).rejects.toThrow(/unavailable/)
    await expect(unavailable().decrypt('abc')).rejects.toThrow(/unavailable/)
    const broken = createSecretStorage({ ...fakeSafe(), isAsyncEncryptionAvailable: () => Promise.reject(new Error('x')) })
    await expect(broken.isAvailable()).resolves.toBe(false)
  })

  it.each(['basic_text', 'unknown'])('rejects the %s backend on Linux', async (backend) => {
    await expect(createSecretStorage(fakeSafe({ backend }), 'linux').isAvailable()).resolves.toBe(false)
  })

  it.each(['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'])('accepts %s on Linux', async (backend) => {
    await expect(createSecretStorage(fakeSafe({ backend }), 'linux').isAvailable()).resolves.toBe(true)
  })

  it('rejects weakly protected Linux ciphertext but accepts v10 on Windows', async () => {
    const safe = fakeSafe({ prefix: 'v10' })
    await expect(createSecretStorage(safe, 'linux').encrypt(KEY)).rejects.toThrow(/did not protect/)
    const encrypted = await createSecretStorage(safe, 'win32').encrypt(KEY)
    await expect(createSecretStorage(safe, 'linux').decrypt(encrypted)).resolves.toEqual({ value: KEY, rotate: true })
  })
})

describe('stored hosted key', () => {
  const withKey = () => updateConfig(defaultConfig(), { provider: 'hosted', hostedApiKey: KEY })

  it('writes only ciphertext and restores the key', async () => {
    const dir = tempDir()
    const saved = await new AssistantConfigStore(dir, secure(), {}).save(withKey(), { hostedApiKey: KEY })
    expect(saved.hostedKeySessionOnly).toBeUndefined()
    expect(stored(dir).hostedApiKeyEncrypted).toBeTruthy()
    expect(stored(dir)).not.toHaveProperty('hostedApiKey')
    expectNoPlainKey(dir)
    const loaded = await new AssistantConfigStore(dir, secure(), {}).load()
    expect(loaded.hostedApiKey).toBe(KEY)
    expect(loaded.provider).toBe('hosted')
  })

  it('never writes a key through the plain settings writer', () => {
    const dir = tempDir()
    saveConfig(dir, withKey())
    expectNoPlainKey(dir)
  })

  it('migrates an existing plain-text key', async () => {
    const dir = tempDir()
    writeFileSync(configPath(dir), JSON.stringify({ provider: 'hosted', model: 'm', hostedApiKey: KEY }))
    const loaded = await new AssistantConfigStore(dir, secure(), {}).load()
    expect(loaded.hostedApiKey).toBe(KEY)
    expect(stored(dir).model).toBe('m')
    expect(stored(dir).hostedApiKeyEncrypted).toBeTruthy()
    expectNoPlainKey(dir)
    expect((await new AssistantConfigStore(dir, secure(), {}).load()).hostedApiKey).toBe(KEY)
  })

  it('drops an empty legacy key field', async () => {
    const dir = tempDir()
    writeFileSync(configPath(dir), JSON.stringify({ hostedApiKey: '' }))
    await new AssistantConfigStore(dir, secure(), {}).load()
    expect(stored(dir)).not.toHaveProperty('hostedApiKey')
  })

  it('removes a plain-text key from disk when secure storage is unavailable', async () => {
    const dir = tempDir()
    writeFileSync(configPath(dir), JSON.stringify({ hostedApiKey: KEY }))
    const loaded = await new AssistantConfigStore(dir, unavailable(), {}).load()
    expect(loaded).toMatchObject({ hostedApiKey: KEY, hostedKeySessionOnly: true })
    expectNoPlainKey(dir)
  })

  it('keeps a new key in memory only when storage is unavailable or encryption fails', async () => {
    const failing = createSecretStorage({ ...fakeSafe(), encryptStringAsync: () => Promise.reject(new Error(KEY)) }, 'win32')
    for (const storage of [unavailable(), failing]) {
      const dir = tempDir()
      const store = new AssistantConfigStore(dir, storage, {})
      const saved = await store.save(withKey(), { hostedApiKey: KEY })
      expect(saved).toMatchObject({ hostedApiKey: KEY, hostedKeySessionOnly: true })
      const again = await store.save(updateConfig(saved, { model: 'other' }), { model: 'other' })
      expect(again.hostedKeySessionOnly).toBe(true)
      expectNoPlainKey(dir)
      expect((await new AssistantConfigStore(dir, storage, {}).load()).hostedApiKey).toBe('')
    }
  })

  it('keeps the stored key across other changes and removes it on clear', async () => {
    const dir = tempDir()
    const store = new AssistantConfigStore(dir, secure(), {})
    const saved = await store.save(withKey(), { hostedApiKey: KEY })
    await store.save(updateConfig(saved, { model: 'other' }), { model: 'other' })
    expect((await new AssistantConfigStore(dir, secure(), {}).load()).hostedApiKey).toBe(KEY)
    await store.save(updateConfig(saved, { clearHostedKey: true }), { clearHostedKey: true })
    expect(stored(dir)).not.toHaveProperty('hostedApiKeyEncrypted')
  })

  it('preserves unreadable ciphertext until the user replaces it', async () => {
    const dir = tempDir()
    await new AssistantConfigStore(dir, secure(), {}).save(withKey(), { hostedApiKey: KEY })
    const locked = new AssistantConfigStore(dir, unavailable(), {})
    const loaded = await locked.load()
    expect(loaded.hostedApiKey).toBe('')
    await locked.save(updateConfig(loaded, { model: 'other' }), { model: 'other' })
    expect((await new AssistantConfigStore(dir, secure(), {}).load()).hostedApiKey).toBe(KEY)
  })

  it('re-encrypts when the platform asks for rotation', async () => {
    const dir = tempDir()
    await new AssistantConfigStore(dir, secure(), {}).save(withKey(), { hostedApiKey: KEY })
    const rotating = createSecretStorage(fakeSafe({ prefix: 'v12', rotate: true }), 'win32')
    await new AssistantConfigStore(dir, rotating, {}).load()
    expect(Buffer.from(stored(dir).hostedApiKeyEncrypted ?? '', 'base64').subarray(0, 3).toString()).toBe('v12')
  })

  it('does not persist a key from the environment', async () => {
    const dir = tempDir()
    const store = new AssistantConfigStore(dir, secure(), { LIGHTSPEED_HOSTED_API_KEY: KEY })
    const loaded = await store.load()
    expect(loaded.hostedApiKey).toBe(KEY)
    await store.save(updateConfig(loaded, { model: 'other' }), { model: 'other' })
    expect(stored(dir)).not.toHaveProperty('hostedApiKeyEncrypted')
  })

  it('writes nothing to the console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => undefined)
    )
    const dir = tempDir()
    writeFileSync(configPath(dir), JSON.stringify({ hostedApiKey: KEY }))
    await new AssistantConfigStore(dir, unavailable(), {}).load()
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled()
    }
  })
})

describe('keeping the hosted key out of output', () => {
  function session(provider = new FakeProvider()) {
    return new ChatSession({
      config: updateConfig(defaultConfig(), { provider: 'hosted', hostedApiKey: KEY }),
      createProvider: () => provider
    })
  }

  async function tab() {
    const host = new FakeTabHost()
    const manager = new TabManager(host)
    const id = (await manager.createTab(`https://example.com/${KEY}`)).snapshot.activeTabId ?? ''
    return { host, manager, id }
  }

  it('scrubs raw, URL-encoded, and JSON-escaped forms', () => {
    const key = 'a/b"c d'
    const text = `${key} ${encodeURIComponent(key)} ${JSON.stringify(key)}`
    expect(scrubSecrets(text, [key, ''])).toBe('[redacted] [redacted] "[redacted]"')
  })

  it('scrubs every page and control field', async () => {
    const { host, manager, id } = await tab()
    host.setPage(id, {
      url: `https://example.com/${KEY}`,
      title: KEY,
      selectedText: KEY,
      visibleText: `key ${KEY}`,
      fields: [{ type: 'text', name: KEY, value: KEY, autocomplete: '' }]
    })
    const context = await collectAssistantContext(
      manager,
      { includePage: true, chrome: { id: KEY, label: KEY, role: KEY, type: 'text', value: KEY, text: KEY } },
      [KEY]
    )
    expect(JSON.stringify(context)).not.toContain(KEY)
    expect(context.preview).toContain('[redacted]')
  })

  it('leaves no partial key at a truncation boundary', async () => {
    const { host, manager, id } = await tab()
    const visibleText = `${'x'.repeat(CONTEXT_LIMITS.visibleText - 8)}${KEY}`
    host.setPage(id, { url: '', title: '', selectedText: '', visibleText, fields: [] })
    const context = await collectAssistantContext(manager, { includePage: true }, [KEY])
    expect(JSON.stringify(context)).not.toContain(KEY.slice(0, 6))
  })

  it('scrubs failed page reads', async () => {
    const { host, manager, id } = await tab()
    host.failPageRead(id, `failed near ${KEY}`)
    const context = await collectAssistantContext(manager, { includePage: true }, [KEY])
    expect(JSON.stringify(context)).not.toContain(KEY)
  })

  it('always hides the key field, even before the key is saved', async () => {
    const { manager } = await tab()
    const context = await collectAssistantContext(manager, {
      includePage: false,
      chrome: { id: 'assistant-hosted-key', label: 'Field', role: 'input', type: 'text', value: 'unsaved', text: '' }
    })
    expect(context.chrome?.value).toBe('[redacted]')
  })

  it('scrubs context attached to a message', async () => {
    const provider = new FakeProvider()
    const page = extractPageContext({ url: '', title: '', selectedText: '', visibleText: KEY, fields: [] })
    const snapshot = await session(provider).send('Hi', buildAssistantContext(page, null))
    expect(JSON.stringify([snapshot, provider.lastRequest?.messages])).not.toContain(KEY)
  })

  it('scrubs provider errors', async () => {
    const provider = new FakeProvider()
    provider.error = new Error(`Invalid key ${KEY}`)
    const snapshot = await session(provider).send('Hi')
    expect(snapshot.error).toBe('Invalid key [redacted]')
    expect(JSON.stringify(snapshot)).not.toContain(KEY)
  })

  it('scrubs a key split across streamed chunks', async () => {
    const provider = new FakeProvider()
    provider.chunks = ['Your key is plai', 'nlooking-9f8', 'e7d6c and pl', 'an']
    const chat = session(provider)
    const events: unknown[] = []
    chat.onEvent((event) => events.push(event))
    await chat.send('Hi')
    expect(chat.getLastAssistantReply()).toBe('Your key is [redacted] and plan')
    expect(JSON.stringify(events)).not.toContain(KEY)
  })

  it('drops model names containing the key and remembers replaced keys', async () => {
    const provider = new FakeProvider()
    provider.models = ['good', KEY]
    const chat = session(provider)
    expect((await chat.refreshModels()).models).not.toContain(KEY)
    await Promise.all([chat.updateSettings({ hostedApiKey: 'second' }), chat.updateSettings({ model: 'good' })])
    expect(chat.getSecrets()).toEqual([KEY, 'second'])
    expect(chat.getSnapshot().settings.model).toBe('good')
  })
})
