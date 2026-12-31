import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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
    hostedConfigured: config.hostedApiKey.length > 0
  }
}

export function configPath(directory: string): string {
  return join(directory, CONFIG_FILE)
}

export function loadConfig(directory: string, env: EnvLike = process.env): AssistantConfig {
  let stored = defaultConfig()
  try {
    const raw = readFileSync(configPath(directory), 'utf8')
    const parsed = JSON.parse(raw) as Partial<AssistantConfig>
    stored = {
      ...stored,
      provider: readProvider(typeof parsed.provider === 'string' ? parsed.provider : undefined, stored.provider),
      model: typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model.trim() : stored.model,
      localBaseUrl:
        typeof parsed.localBaseUrl === 'string' && parsed.localBaseUrl.trim()
          ? parsed.localBaseUrl.trim()
          : stored.localBaseUrl,
      hostedBaseUrl:
        typeof parsed.hostedBaseUrl === 'string' && parsed.hostedBaseUrl.trim()
          ? parsed.hostedBaseUrl.trim()
          : stored.hostedBaseUrl,
      hostedApiKey: typeof parsed.hostedApiKey === 'string' ? parsed.hostedApiKey : '',
      hostedConfigured: false
    }
  } catch {
    stored = defaultConfig()
  }

  const merged = applyEnv(stored, env)
  return {
    ...merged,
    hostedConfigured: merged.hostedApiKey.length > 0
  }
}

export function saveConfig(directory: string, config: AssistantConfig): void {
  const path = configPath(directory)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(
    path,
    `${JSON.stringify(
      {
        provider: config.provider,
        model: config.model,
        localBaseUrl: config.localBaseUrl,
        hostedBaseUrl: config.hostedBaseUrl,
        hostedApiKey: config.hostedApiKey
      },
      null,
      2
    )}\n`,
    'utf8'
  )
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
    hostedConfigured: hostedApiKey.length > 0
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
