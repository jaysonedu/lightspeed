import type { SessionMemoryState } from '../../shared/memory'

export type MemoryElements = { status: HTMLElement; toggle: HTMLButtonElement; clear: HTMLButtonElement }

export function getMemoryElements(): MemoryElements {
  const find = <T extends HTMLElement>(id: string): T => {
    const element = document.getElementById(id)
    if (!element) throw new Error(`Missing element #${id}`)
    return element as T
  }
  return { status: find('memory-status'), toggle: find('memory-toggle'), clear: find('memory-clear') }
}

export function renderMemory(elements: MemoryElements, state: SessionMemoryState): void {
  const count = `${state.pages} ${state.pages === 1 ? 'page' : 'pages'}`
  elements.status.textContent = state.enabled ? `Session memory on · ${count}` : 'Session memory paused'
  elements.status.title = state.enabled
    ? 'The assistant sees your current page and relevant activity from this session. It is kept in memory only.'
    : 'Nothing is recorded or shared with the assistant while paused.'
  elements.status.classList.toggle('on', state.enabled)
  elements.toggle.textContent = state.enabled ? 'Pause' : 'Resume'
  elements.toggle.setAttribute('aria-pressed', String(!state.enabled))
  elements.toggle.dataset.enabled = String(state.enabled)
}
