import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ProviderId } from '../../shared/assistant'

// Remembers only whether tracking is on, separately for each provider.
// Tracking defaults to on for a local model and off for a hosted one.
export class MemoryPreference {
  private readonly file: string
  private choices: Partial<Record<ProviderId, boolean>> = {}

  constructor(private readonly directory: string) {
    this.file = join(directory, 'session-memory.json')
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8')) as Record<string, unknown>
      for (const id of ['local', 'hosted'] as const) {
        if (typeof parsed[id] === 'boolean') this.choices[id] = parsed[id]
      }
    } catch {
      // Missing or unreadable means defaults.
    }
  }

  get(provider: ProviderId): boolean {
    return this.choices[provider] ?? provider === 'local'
  }

  set(provider: ProviderId, enabled: boolean): void {
    this.choices[provider] = enabled
    try {
      mkdirSync(this.directory, { recursive: true })
      writeFileSync(this.file, JSON.stringify(this.choices))
    } catch {
      console.warn('Lightspeed could not save the session tracking choice.')
    }
  }
}
