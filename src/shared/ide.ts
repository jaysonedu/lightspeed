import type { PageContext, ChromeContext } from './context'

export const IDE_PROTOCOL = 'lightspeed-ide/1'
export const IDE_LOOPBACK_HOST = '127.0.0.1'
export const DEFAULT_HANDSHAKE_TIMEOUT_MS = 120_000
export const DEFAULT_SESSION_TIMEOUT_MS = 30 * 60_000
export const DEFAULT_REQUEST_TIMEOUT_MS = 8_000
export const IDE_BODY_LIMIT = 64 * 1024

export type IdeConnectionStatus = 'disconnected' | 'waiting' | 'connected' | 'error'

export type IdeWorkspaceContext = {
  workspace: string
  file: string
  selection: string
  notes: string
}

export type BrowserIdePayload = {
  page: PageContext | null
  chrome: ChromeContext | null
  preview: string
  assistantReply: string
  sentAt: number
}

export type IdePublicState = {
  status: IdeConnectionStatus
  protocol: typeof IDE_PROTOCOL
  companionUrl: string | null
  pairingToken: string | null
  handshakeExpiresAt: number | null
  sessionId: string | null
  clientName: string | null
  error: string | null
  ideContext: IdeWorkspaceContext | null
  lastSentAt: number | null
}

export type IdeHandshakeRequest = {
  protocol: string
  token: string
  client: string
}

export type IdeHandshakeSuccess = {
  protocol: typeof IDE_PROTOCOL
  sessionId: string
  sessionToken: string
  expiresAt: number
}

export type IdeErrorBody = {
  error: string
}
