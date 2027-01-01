import type { IdePublicState } from '../../shared/ide'

export type IdeElements = {
  status: HTMLElement
  detail: HTMLElement
  token: HTMLElement
  context: HTMLElement
  connect: HTMLButtonElement
  disconnect: HTMLButtonElement
  send: HTMLButtonElement
  ask?: HTMLButtonElement
}

function requireElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id)
  if (!element) {
    throw new Error(`Missing IDE element #${id}`)
  }
  return element as T
}

export function getIdeElements(): IdeElements {
  return {
    status: requireElement('ide-status'),
    detail: requireElement('ide-detail'),
    token: requireElement('ide-token'),
    context: requireElement('ide-context'),
    connect: requireElement('ide-connect') as HTMLButtonElement,
    disconnect: requireElement('ide-disconnect') as HTMLButtonElement,
    send: requireElement('ide-send') as HTMLButtonElement,
    ask: requireElement('ide-ask') as HTMLButtonElement
  }
}

export function renderIde(elements: IdeElements, state: IdePublicState): void {
  const labels: Record<IdePublicState['status'], string> = {
    disconnected: 'Disconnected',
    waiting: 'Waiting for handshake',
    connected: 'Connected',
    error: 'Connection error'
  }
  elements.status.textContent = labels[state.status]
  elements.connect.hidden = state.status === 'waiting' || state.status === 'connected'
  elements.disconnect.hidden = state.status === 'disconnected'
  elements.send.hidden = state.status !== 'connected'

  if (state.status === 'waiting' && state.pairingToken) {
    elements.detail.textContent = state.companionUrl
      ? `Open ${state.companionUrl} and complete the handshake with this pairing token.`
      : 'Complete the handshake with this pairing token.'
    elements.token.hidden = false
    elements.token.textContent = state.pairingToken
  } else if (state.status === 'connected') {
    elements.detail.textContent = state.clientName
      ? `Connected to ${state.clientName}. Send the current page and assistant reply when you are ready.`
      : 'Connected. Send the current page and assistant reply when you are ready.'
    elements.token.hidden = true
    elements.token.textContent = ''
  } else {
    elements.detail.textContent =
      state.error ?? 'Connect to open the local companion page and start a handshake.'
    elements.token.hidden = true
    elements.token.textContent = ''
  }

  if (state.ideContext) {
    const lines = [
      state.ideContext.workspace ? `Workspace: ${state.ideContext.workspace}` : '',
      state.ideContext.file ? `File: ${state.ideContext.file}` : '',
      state.ideContext.selection ? `Selection: ${state.ideContext.selection}` : '',
      state.ideContext.notes ? `Notes: ${state.ideContext.notes}` : ''
    ].filter(Boolean)
    elements.context.hidden = lines.length === 0
    elements.context.textContent = lines.join('\n')
  } else {
    elements.context.hidden = true
    elements.context.textContent = ''
  }
  if (elements.ask) {
    elements.ask.hidden = state.status !== 'connected' || elements.context.hidden
  }
}
