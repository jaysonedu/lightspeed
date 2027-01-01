import { IDE_CONTEXT_CHANGED, IDE_CONTEXT_GONE, IDE_CONTEXT_UNREVIEWED } from '../../shared/context'
import type { IdePublicState } from '../../shared/ide'

export type IdeReviewElements = {
  notice: HTMLElement
  actions: HTMLElement
  togglePage: HTMLButtonElement
  refresh: HTMLButtonElement
  preview: HTMLElement
}

export type IdeReviewStatus = 'fresh' | 'changed' | 'gone'

export function ideFingerprint(state: IdePublicState | null): string | null {
  const context = state?.status === 'connected' ? state.ideContext : null
  if (!context) {
    return null
  }
  const values = [context.workspace, context.file, context.selection, context.notes]
  return values.some((value) => value.trim()) ? JSON.stringify([state?.sessionId, ...values]) : null
}

export function reviewStatus(reviewed: string | null, current: string | null): IdeReviewStatus {
  if (!current) return 'gone'
  return reviewed === current ? 'fresh' : 'changed'
}

// Maps a rejection from the main process to a review status.
export function statusFromError(error: unknown): IdeReviewStatus | null {
  const message = error instanceof Error ? error.message : String(error ?? '')
  if (message.includes(IDE_CONTEXT_GONE)) return 'gone'
  if (message.includes(IDE_CONTEXT_CHANGED) || message.includes(IDE_CONTEXT_UNREVIEWED)) return 'changed'
  return null
}

export function cleanIpcError(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : fallback
}

export function getIdeReviewElements(): IdeReviewElements {
  const find = <T extends HTMLElement>(id: string): T => {
    const element = document.getElementById(id)
    if (!element) throw new Error(`Missing element #${id}`)
    return element as T
  }
  return {
    notice: find('assistant-context-notice'),
    actions: find('assistant-context-actions'),
    togglePage: find<HTMLButtonElement>('assistant-context-page'),
    refresh: find<HTMLButtonElement>('assistant-context-refresh'),
    preview: find('assistant-context-preview')
  }
}

export function renderIdeReview(
  elements: IdeReviewElements,
  review: { status: IdeReviewStatus; includePage: boolean } | null
): void {
  const status = review?.status ?? 'fresh'
  elements.actions.hidden = !review
  elements.notice.hidden = status === 'fresh'
  elements.preview.classList.toggle('stale', status !== 'fresh')
  elements.togglePage.hidden = status !== 'fresh'
  elements.togglePage.textContent = review?.includePage ? 'Remove page context' : 'Add page context'
  elements.refresh.hidden = status !== 'changed'
  elements.notice.textContent =
    status === 'changed'
      ? 'The IDE context changed. Refresh the preview and review it, or cancel, before sending.'
      : status === 'gone'
        ? 'The IDE context is no longer available. Cancel this preview before sending.'
        : ''
}
