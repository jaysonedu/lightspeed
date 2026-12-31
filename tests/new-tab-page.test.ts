import { describe, expect, it } from 'vitest'
import { NEW_TAB_HTML, newTabResponse } from '../src/main/new-tab-page'

describe('new tab page', () => {
  it('renders a local start page for an empty tab', () => {
    expect(NEW_TAB_HTML).toContain('Lightspeed')
    expect(NEW_TAB_HTML).toContain('Enter an address or search the web')
  })

  it('serves the start page as HTML', async () => {
    const response = newTabResponse()
    expect(response.headers.get('content-type')).toContain('text/html')
    await expect(response.text()).resolves.toContain('New Tab')
  })
})
