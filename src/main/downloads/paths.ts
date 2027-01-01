import { existsSync } from 'node:fs'
import { basename, join, resolve, sep } from 'node:path'
import { sanitizeDownloadFilename } from '../../shared/downloads'

export function uniqueDownloadPath(
  directory: string,
  filename: string,
  exists: (path: string) => boolean = existsSync
): string {
  const safe = sanitizeDownloadFilename(basename(filename))
  const first = join(directory, safe)
  if (!exists(first)) {
    return first
  }

  const dot = safe.lastIndexOf('.')
  const stem = dot > 0 ? safe.slice(0, dot) : safe
  const ext = dot > 0 ? safe.slice(dot) : ''
  for (let index = 1; index < 1000; index += 1) {
    const candidate = join(directory, `${stem} (${index})${ext}`)
    if (!exists(candidate)) {
      return candidate
    }
  }
  return join(directory, `${stem}-${Date.now()}${ext}`)
}

export function isInsideDirectory(directory: string, target: string): boolean {
  const root = resolve(directory)
  const path = resolve(target)
  return path === root || path.startsWith(root.endsWith(sep) ? root : `${root}${sep}`)
}
