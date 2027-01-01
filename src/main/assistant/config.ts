import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  DEFAULT_HOSTED_BASE_URL,
  DEFAULT_HOSTED_MODEL,
  DEFAULT_LOCAL_BASE_URL,
  DEFAULT_LOCAL_MODEL,
  type AssistantSettingsUpdate,
  type ProviderId,
  type PublicAssistantSettings
} from '../../shared/assistant'
import type { SecretStorage } from './secret-storage'

export type AssistantSecrets = {
  hostedApiKey: string
}

export type AssistantConfig = PublicAssistantSettings & AssistantSecrets

export type EnvLike = Record<string, string | undefined>

const CONFIG_FILE = 'assistant.json'

function readProvider(value: string | undefined, fallback: ProviderId): ProviderId {
  return value === 'hosted' || value === 'local' ? value : fallback
}

export function defaultConfig(): AssistantConfig {
  return {
    provider: 'local',
    model: DEFAULT_LOCAL_MODEL,
    localBaseUrl: DEFAULT_LOCAL_BASE_URL,
    hostedBaseUrl: DEFAULT_HOSTED_BASE_URL,
    hostedConfigured: false,
    hostedApiKey: ''
  }
}

export function applyEnv(config: AssistantConfig, env: EnvLike): AssistantConfig {
  const hostedApiKey = env.LIGHTSPEED_HOSTED_API_KEY?.trim() || config.hostedApiKey
  const provider = readProvider(env.LIGHTSPEED_PROVIDER, config.provider)
  const localModel =
    env.LIGHTSPEED_LOCAL_MODEL?.trim() || (config.provider === 'local' ? config.model : DEFAULT_LOCAL_MODEL)
  const hostedModel =
    env.LIGHTSPEED_HOSTED_MODEL?.trim() || (config.provider === 'hosted' ? config.model : DEFAULT_HOSTED_MODEL)

  return {
    provider,
    model: provider === 'hosted' ? hostedModel : localModel,
    localBaseUrl: env.LIGHTSPEED_LOCAL_BASE_URL?.trim() || config.localBaseUrl,
    hostedBaseUrl: env.LIGHTSPEED_HOSTED_BASE_URL?.trim() || config.hostedBaseUrl,
    hostedApiKey,
    hostedConfigured: hostedApiKey.length > 0
  }
}

export function publicSettings(config: AssistantConfig): PublicAssistantSettings {
  return {
    provider: config.provider,
    model: config.model,
    localBaseUrl: config.localBaseUrl,
    hostedBaseUrl: config.hostedBaseUrl,
    hostedConfigured: config.hostedApiKey.length > 0,
    ...(config.hostedKeySessionOnly && config.hostedApiKey ? { hostedKeySessionOnly: true } : {})
  }
}

export function configPath(directory: string): string {
  return join(directory, CONFIG_FILE)
}

type StoredConfig = Partial<Record<keyof AssistantConfig | 'hostedApiKeyEncrypted', unknown>>

// On Windows, antivirus and indexing can briefly hold a file and make these fail.
const TRANSIENT_ERRORS = new Set(['EPERM', 'EACCES', 'EBUSY'])
const RETRY_DELAYS_MS = [10, 20, 40, 80, 160, 320]

function errorCode(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | null)?.code
  return typeof code === 'string' ? code : ''
}

function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function retryTransient<T>(operation: () => T): T {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return operation()
    } catch (error) {
      const delay = RETRY_DELAYS_MS[attempt]
      if (delay === undefined || !TRANSIENT_ERRORS.has(errorCode(error))) {
        throw error
      }
      pause(delay)
    }
  }
}

function readStored(directory: string): StoredConfig {
  try {
    const parsed: unknown = JSON.parse(retryTransient(() => readFileSync(configPath(directory), 'utf8')))
    return parsed && typeof parsed === 'object' ? (parsed as StoredConfig) : {}
  } catch {
    return {}
  }
}

function storedText(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

function settingsFrom(stored: StoredConfig): AssistantConfig {
  const defaults = defaultConfig()
  return {
    ...defaults,
    provider: readProvider(typeof stored.provider === 'string' ? stored.provider : undefined, defaults.provider),
    model: storedText(stored.model, defaults.model),
    localBaseUrl: storedText(stored.localBaseUrl, defaults.localBaseUrl),
    hostedBaseUrl: storedText(stored.hostedBaseUrl, defaults.hostedBaseUrl)
  }
}

function writeStored(directory: string, config: AssistantConfig, encryptedKey: string): void {
  const path = configPath(directory)
  const temporary = `${path}.${process.pid}.tmp`
  const body = {
    provider: config.provider,
    model: config.model,
    localBaseUrl: config.localBaseUrl,
    hostedBaseUrl: config.hostedBaseUrl,
    ...(encryptedKey ? { hostedApiKeyEncrypted: encryptedKey } : {})
  }
  try {
    mkdirSync(dirname(path), { recursive: true })
    // Replace the file in one step so a crash cannot leave a partial write.
    const content = `${JSON.stringify(body, null, 2)}\n`
    retryTransient(() => writeFileSync(temporary, content, { encoding: 'utf8', mode: 0o600 }))
    retryTransient(() => renameSync(temporary, path))
  } catch (error) {
    try {
      rmSync(temporary, { force: true })
    } catch {
      // The temporary file holds no plain-text key.
    }
    // The message carries only the error code.
    const code = errorCode(error)
    throw new Error(`Assistant settings could not be saved${code ? ` (${code})` : ''}.`, { cause: error })
  }
}

export function loadConfig(directory: string, env: EnvLike = process.env): AssistantConfig {
  return applyEnv(settingsFrom(readStored(directory)), env)
}

export function saveConfig(directory: string, config: AssistantConfig): void {
  writeStored(directory, config, '')
}

// Owns the hosted key on disk. Only ciphertext is ever written.
export class AssistantConfigStore {
  private encryptedKey = ''

  constructor(
    private readonly directory: string,
    private readonly secrets: SecretStorage,
    private readonly env: EnvLike = process.env
  ) {}

  async load(): Promise<AssistantConfig> {
    const stored = readStored(this.directory)
    const settings = settingsFrom(stored)
    const legacyKey = storedText(stored.hostedApiKey, '')
    this.encryptedKey = storedText(stored.hostedApiKeyEncrypted, '')
    let key = ''
    let sessionOnly = false
    let needsRewrite = 'hostedApiKey' in stored

    if (legacyKey) {
      key = legacyKey
      sessionOnly = !(await this.protect(key))
    } else if (this.encryptedKey) {
      try {
        const { value, rotate } = await this.secrets.decrypt(this.encryptedKey)
        key = value.trim()
        if (rotate && key) {
          sessionOnly = !(await this.protect(key))
          needsRewrite = true
        }
      } catch {
        // Keep the ciphertext so a temporarily locked keyring can unlock it later.
        key = ''
      }
    }

    if (needsRewrite) {
      this.rewrite(settings, 'hostedApiKey' in stored)
    }

    const config = applyEnv({ ...settings, hostedApiKey: key }, this.env)
    return sessionOnly && !this.env.LIGHTSPEED_HOSTED_API_KEY?.trim()
      ? { ...config, hostedKeySessionOnly: true }
      : config
  }

  // The stored key changes only when the user enters or clears one, so a key
  // supplied through the environment is never written to disk.
  async save(config: AssistantConfig, update: AssistantSettingsUpdate): Promise<AssistantConfig> {
    const next = { ...config }
    const previous = this.encryptedKey
    if (update.clearHostedKey || update.hostedApiKey !== undefined) {
      delete next.hostedKeySessionOnly
      if (!(await this.protect(update.clearHostedKey ? '' : config.hostedApiKey))) {
        next.hostedKeySessionOnly = true
      }
    }
    try {
      writeStored(this.directory, next, this.encryptedKey)
    } catch (error) {
      // Stay in step with what is still on disk.
      this.encryptedKey = previous
      throw error
    }
    return next
  }

  private async protect(key: string): Promise<boolean> {
    this.encryptedKey = ''
    if (!key) {
      return true
    }
    try {
      this.encryptedKey = await this.secrets.encrypt(key)
      return this.encryptedKey.length > 0
    } catch {
      return false
    }
  }

  private rewrite(settings: AssistantConfig, hasPlainKey: boolean): void {
    try {
      writeStored(this.directory, settings, this.encryptedKey)
    } catch {
      if (!hasPlainKey) {
        // The older ciphertext is still usable, and rotation can happen next time.
        return
      }
      // If the file cannot be replaced, remove it so no plain-text key remains.
      try {
        retryTransient(() => rmSync(configPath(this.directory), { force: true }))
      } catch {
        console.warn('Lightspeed could not remove an outdated assistant settings file.')
      }
    }
  }
}

export function updateConfig(current: AssistantConfig, update: AssistantSettingsUpdate): AssistantConfig {
  const provider = update.provider ?? current.provider
  const hostedApiKey = update.clearHostedKey
    ? ''
    : update.hostedApiKey !== undefined
      ? update.hostedApiKey.trim()
      : current.hostedApiKey

  const next: AssistantConfig = {
    provider,
    model: update.model?.trim() || current.model,
    localBaseUrl: update.localBaseUrl?.trim() || current.localBaseUrl,
    hostedBaseUrl: update.hostedBaseUrl?.trim() || current.hostedBaseUrl,
    hostedApiKey,
    hostedConfigured: hostedApiKey.length > 0,
    ...(current.hostedKeySessionOnly && hostedApiKey ? { hostedKeySessionOnly: true } : {})
  }

  if (update.provider && !update.model) {
    next.model = provider === 'hosted' ? DEFAULT_HOSTED_MODEL : DEFAULT_LOCAL_MODEL
  }

  return next
}

export function assertProviderReady(config: AssistantConfig): void {
  if (!config.model.trim()) {
    throw new Error('Choose a model before sending a message.')
  }
  if (config.provider === 'local' && !config.localBaseUrl.trim()) {
    throw new Error('Set a local model endpoint before sending a message.')
  }
  if (config.provider === 'hosted' && !config.hostedApiKey.trim()) {
    throw new Error('Add a hosted API key before using the hosted provider.')
  }
  if (config.provider === 'hosted' && !config.hostedBaseUrl.trim()) {
    throw new Error('Set a hosted provider endpoint before sending a message.')
  }
}
