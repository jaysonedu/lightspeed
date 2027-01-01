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

  it('ships a working assistant chat panel', () => {
    expect(html).toContain('data-region="assistant-rail"')
    expect(html).toContain('id="assistant-input"')
    expect(html).toContain('id="assistant-send"')
    expect(html).toContain('id="assistant-stop"')
    expect(html).toContain('id="assistant-provider"')
    expect(html).toContain('id="assistant-model"')
    expect(html).not.toContain('The assistant panel will sit beside the page')
  })

  it('ships a content security policy that keeps the chrome on local assets', () => {
    expect(html).toContain('Content-Security-Policy')
    expect(html).toContain("default-src 'self'")
    expect(html).toContain("script-src 'self'")
  })

  it('loads the renderer entry module', () => {
    expect(html).toContain('src="./src/main.ts"')
  })

  it('ships page-context and IDE connection controls', () => {
    expect(html).toContain('id="ask-page"')
    expect(html).toContain('id="assistant-context-preview"')
    expect(html).toContain('id="ide-connect"')
    expect(html).toContain('id="ide-send"')
    expect(html).toContain('data-ask="address"')
    expect(html).toContain('id="ask-menu-action"')
  })

  it('ships history, bookmarks, and downloads controls', () => {
    expect(html).toContain('id="open-history"')
    expect(html).toContain('id="open-bookmarks"')
    expect(html).toContain('id="open-downloads"')
    expect(html).toContain('id="downloads-panel"')
    expect(html).toContain('id="status-download"')
  })
})
