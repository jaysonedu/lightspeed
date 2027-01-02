/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest'
import { getMemoryElements, renderMemory } from '../src/renderer/src/memory'

describe('session memory controls', () => {
  it('shows whether tracking is on', () => {
    document.body.innerHTML = '<span id="memory-status"></span><button id="memory-toggle"></button><button id="memory-clear"></button>'
    const el = getMemoryElements()
    renderMemory(el, { enabled: true, pages: 1, events: 2 })
    expect(el.status.textContent).toBe('Session memory on · 1 page')
    expect(el.toggle.textContent).toBe('Pause')
    renderMemory(el, { enabled: true, pages: 3, events: 2 })
    expect(el.status.textContent).toContain('3 pages')
    renderMemory(el, { enabled: false, pages: 3, events: 2 })
    expect(el.status.textContent).toBe('Session memory paused')
    expect(el.toggle.textContent).toBe('Resume')
    expect(el.toggle.dataset.enabled).toBe('false')
  })
})
