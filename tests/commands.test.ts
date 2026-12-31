import { describe, expect, it } from 'vitest'
import {
  readNavigateInput,
  readOptionalUrl,
  readTabId,
  readViewport
} from '../src/main/browser/commands'

describe('browser IPC commands', () => {
  it('reads a tab id and rejects empty values', () => {
    expect(readTabId('tab-1')).toBe('tab-1')
    expect(() => readTabId('')).toThrow(/tab id/)
    expect(() => readTabId(12)).toThrow(/tab id/)
  })

  it('accepts an omitted or string tab address', () => {
    expect(readOptionalUrl(undefined)).toBeUndefined()
    expect(readOptionalUrl('example.com')).toBe('example.com')
    expect(() => readOptionalUrl(5)).toThrow(/string/)
  })

  it('reads a navigate payload', () => {
    expect(readNavigateInput({ tabId: 'abc', input: 'example.com' })).toEqual({
      tabId: 'abc',
      input: 'example.com'
    })
    expect(() => readNavigateInput({ tabId: 'abc' })).toThrow(/address/)
    expect(() => readNavigateInput(null)).toThrow(/tab id and address/)
    expect(() => readNavigateInput({ tabId: '', input: 'example.com' })).toThrow(/tab id/)
  })

  it('rejects a malformed viewport', () => {
    expect(readViewport({ x: 0, y: 88, width: 100, height: 100 })).toEqual({
      x: 0,
      y: 88,
      width: 100,
      height: 100
    })
    expect(() => readViewport({ x: 0, y: 88 })).toThrow(/viewport/)
  })
})
