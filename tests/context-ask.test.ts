/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest'
import { findAskTarget, snapshotChromeControl } from '../src/renderer/src/context-ask'

describe('chrome ask actions', () => {
  it('snapshots a chrome control for the assistant', () => {
    document.body.innerHTML = `
      <input id="address-input" data-ask="address" data-ask-label="Address bar" value="https://example.com/" />
      <input id="assistant-hosted-key" type="password" data-ask="hosted-key" data-ask-label="Hosted API key" value="secret-key" />
    `

    const address = document.getElementById('address-input')
    const key = document.getElementById('assistant-hosted-key')
    if (!(address instanceof HTMLInputElement) || !(key instanceof HTMLInputElement)) {
      throw new Error('missing controls')
    }

    expect(findAskTarget(address)).toBe(address)
    expect(snapshotChromeControl(address)).toMatchObject({
      id: 'address-input',
      label: 'Address bar',
      type: 'text',
      value: 'https://example.com/'
    })
    expect(snapshotChromeControl(key).type).toBe('password')
    expect(snapshotChromeControl(key).value).toBe('[redacted]')
  })
})
