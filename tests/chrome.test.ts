import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CHROME_REGIONS } from '../src/shared/chrome'

const html = readFileSync(resolve('src/renderer/index.html'), 'utf8')

describe('browser chrome shell', () => {
  it('exposes the tab strip, address bar, and reserved page regions', () => {
    for (const region of Object.values(CHROME_REGIONS)) {
      expect(html).toContain(`data-region="${region}"`)
    }
  })

  it('ships navigation controls and a real page surface', () => {
    expect(html).toContain('id="go-back"')
    expect(html).toContain('id="go-forward"')
    expect(html).toContain('id="reload"')
    expect(html).toContain('id="address-input"')
    expect(html).toContain('id="new-tab"')
    expect(html).toContain('id="tab-list"')
    expect(html).not.toContain('Tabs and navigation land in a later change')
  })

  it('keeps the assistant rail as a non-functional placeholder', () => {
    expect(html).toContain('data-region="assistant-rail"')
    expect(html).toContain('The assistant panel will sit beside the page')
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
