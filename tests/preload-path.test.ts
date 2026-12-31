import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolvePreloadPath } from '../src/main/preload-path'

describe('preload path', () => {
  it('prefers the sandboxed CommonJS preload output', () => {
    const dir = join('out', 'preload')
    const existing = new Set([join(dir, 'index.mjs'), join(dir, 'index.js')])

    expect(resolvePreloadPath(dir, (path) => existing.has(path))).toBe(join(dir, 'index.js'))
  })

  it('falls back to an ESM preload file when that is all that exists', () => {
    const dir = join('out', 'preload')
    const existing = new Set([join(dir, 'index.mjs')])

    expect(resolvePreloadPath(dir, (path) => existing.has(path))).toBe(join(dir, 'index.mjs'))
  })

  it('throws when no preload build is present', () => {
    expect(() => resolvePreloadPath(join('out', 'preload'), () => false)).toThrow(/not found/)
  })
})
