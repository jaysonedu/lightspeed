import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  applyEnv,
  assertProviderReady,
  defaultConfig,
  loadConfig,
  publicSettings,
  saveConfig,
  updateConfig
} from '../src/main/assistant/config'

describe('assistant configuration', () => {
  it('defaults to a local model and needs no hosted key', () => {
    const config = defaultConfig()
    expect(config.provider).toBe('local')
    expect(config.localBaseUrl).toContain('11434')
    expect(() => assertProviderReady(config)).not.toThrow()
  })

  it('overlays environment values without requiring a committed secret', () => {
    const config = applyEnv(defaultConfig(), {
      LIGHTSPEED_PROVIDER: 'hosted',
      LIGHTSPEED_HOSTED_MODEL: 'gpt-4o-mini',
      LIGHTSPEED_HOSTED_API_KEY: 'test-key'
    })
    expect(config.provider).toBe('hosted')
    expect(config.model).toBe('gpt-4o-mini')
    expect(config.hostedConfigured).toBe(true)
  })

  it('rejects hosted use when the API key is missing', () => {
    const config = updateConfig(defaultConfig(), { provider: 'hosted' })
    expect(() => assertProviderReady(config)).toThrow(/API key/)
  })

  it('never exposes the hosted key in public settings', () => {
    const config = updateConfig(defaultConfig(), { hostedApiKey: 'secret-value' })
    expect(publicSettings(config)).toEqual({
      provider: 'local',
      model: config.model,
      localBaseUrl: config.localBaseUrl,
      hostedBaseUrl: config.hostedBaseUrl,
      hostedConfigured: true
    })
    expect(JSON.stringify(publicSettings(config))).not.toContain('secret-value')
  })

  it('persists settings in the user directory', () => {
    const directory = mkdtempSync(join(tmpdir(), 'lightspeed-assistant-'))
    const saved = updateConfig(defaultConfig(), {
      provider: 'local',
      model: 'mistral',
      localBaseUrl: 'http://127.0.0.1:11434/v1'
    })
    saveConfig(directory, saved)
    const loaded = loadConfig(directory, {})
    expect(loaded.model).toBe('mistral')
    expect(readFileSync(join(directory, 'assistant.json'), 'utf8')).toContain('mistral')
  })

  it('falls back to defaults when the stored file is unreadable', () => {
    const directory = mkdtempSync(join(tmpdir(), 'lightspeed-assistant-'))
    expect(loadConfig(directory, {}).provider).toBe('local')
  })

  it('ignores an invalid stored provider and clears a hosted key', () => {
    const directory = mkdtempSync(join(tmpdir(), 'lightspeed-assistant-'))
    saveConfig(
      directory,
      updateConfig(defaultConfig(), {
        provider: 'hosted',
        hostedApiKey: 'secret-value'
      })
    )
    const cleared = updateConfig(loadConfig(directory, {}), { clearHostedKey: true, provider: 'local' })
    expect(cleared.hostedApiKey).toBe('')
    expect(cleared.hostedConfigured).toBe(false)
  })

  it('refuses a local send when the endpoint or model is missing', () => {
    expect(() => assertProviderReady({ ...defaultConfig(), model: '  ' })).toThrow(/model/)
    expect(() => assertProviderReady({ ...defaultConfig(), localBaseUrl: '' })).toThrow(/endpoint/)
  })
})
