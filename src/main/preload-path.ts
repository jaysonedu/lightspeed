import { existsSync } from 'node:fs'
import { join } from 'node:path'

export function resolvePreloadPath(
  preloadDir: string,
  exists: (path: string) => boolean = existsSync
): string {
  const candidates = [join(preloadDir, 'index.js'), join(preloadDir, 'index.mjs')]
  const match = candidates.find((candidate) => exists(candidate))

  if (!match) {
    throw new Error(`Preload script not found in ${preloadDir}`)
  }

  return match
}
