import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CHROME_REGIONS } from '../src/shared/chrome'

const html = readFileSync(resolve('src/renderer/index.html'), 'utf8')

describe('browser chrome shell', () => {
  it('reserves the later browser regions without implementing them yet', () => {
    for (const region of Object.values(CHROME_REGIONS)) {
      expect(html).toContain(`data-region="${region}"`)
    }
  })

  it('ships a content security policy that keeps the chrome on local assets', () => {
    expect(html).toContain('Content-Security-Policy')
    expect(html).toContain("default-src 'self'")
    expect(html).toContain("script-src 'self'")
  })

  it('loads the renderer entry module', () => {
    expect(html).toContain('src="./src/main.ts"')
  })
})
