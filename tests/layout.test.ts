import { describe, expect, it } from 'vitest'
import { fallbackViewport, isViewportBounds, normalizeViewport } from '../src/main/browser/layout'

describe('page viewport layout', () => {
  it('reserves chrome space for the tab strip, toolbar, rail, and status bar', () => {
    expect(fallbackViewport(1280, 840)).toEqual({
      x: 0,
      y: 88,
      width: 960,
      height: 724
    })
  })

  it('clamps invalid or overflowing bounds to the window', () => {
    expect(normalizeViewport({ x: -20, y: 10.4, width: 5000, height: Number.NaN }, 800, 600)).toEqual({
      x: 0,
      y: 10,
      width: 800,
      height: 0
    })
  })

  it('accepts only numeric viewport objects', () => {
    expect(isViewportBounds({ x: 0, y: 88, width: 960, height: 724 })).toBe(true)
    expect(isViewportBounds({ x: 0, y: 88, width: 960 })).toBe(false)
    expect(isViewportBounds(null)).toBe(false)
  })
})
