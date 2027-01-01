import {
  DEFAULT_HANDSHAKE_TIMEOUT_MS,
  DEFAULT_SESSION_TIMEOUT_MS,
  IDE_PROTOCOL,
  type BrowserIdePayload,
  type IdeConnectionStatus,
  type IdeHandshakeSuccess,
  type IdePublicState,
  type IdeWorkspaceContext
} from '../../shared/ide'
import { createToken, tokensMatch } from './tokens'

export type IdeSessionOptions = {
  handshakeTimeoutMs?: number
  sessionTimeoutMs?: number
  now?: () => number
  createToken?: () => string
}

export class IdeProtocolError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
    this.name = 'IdeProtocolError'
  }
}

type ActiveSession = {
  id: string
  token: string
  clientName: string
  lastSeenAt: number
}

export class IdeSession {
  private status: IdeConnectionStatus = 'disconnected'
  private pairingToken: string | null = null
  private handshakeExpiresAt: number | null = null
  private session: ActiveSession | null = null
  private error: string | null = null
  private ideContext: IdeWorkspaceContext | null = null
  private browserPayload: BrowserIdePayload | null = null
  private companionUrl: string | null = null
  private readonly handshakeTimeoutMs: number
  private readonly sessionTimeoutMs: number
  private readonly now: () => number
  private readonly mintToken: () => string
  private readonly listeners = new Set<(state: IdePublicState) => void>()

  constructor(options: IdeSessionOptions = {}) {
    this.handshakeTimeoutMs = options.handshakeTimeoutMs ?? DEFAULT_HANDSHAKE_TIMEOUT_MS
    this.sessionTimeoutMs = options.sessionTimeoutMs ?? DEFAULT_SESSION_TIMEOUT_MS
    this.now = options.now ?? Date.now
    this.mintToken = options.createToken ?? createToken
  }

  onChange(listener: (state: IdePublicState) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  setCompanionUrl(url: string | null): void {
    this.companionUrl = url
    this.emit()
  }

  getPublicState(): IdePublicState {
    this.refreshExpiry()
    return this.snapshot()
  }

  beginPairing(): IdePublicState {
    this.refreshExpiry()
    if (this.status === 'connected') {
      return this.getPublicState()
    }

    this.status = 'waiting'
    this.pairingToken = this.mintToken()
    this.handshakeExpiresAt = this.now() + this.handshakeTimeoutMs
    this.session = null
    this.error = null
    this.emit()
    return this.getPublicState()
  }

  handshake(token: string, client: string, protocol: string): IdeHandshakeSuccess {
    this.refreshExpiry()

    if (protocol !== IDE_PROTOCOL) {
      throw new IdeProtocolError('The IDE protocol is not supported.', 400)
    }
    if (this.status !== 'waiting' || !this.pairingToken || !this.handshakeExpiresAt) {
      if (this.error === 'The pairing window expired.') {
        throw new IdeProtocolError('The pairing window expired.', 408)
      }
      throw new IdeProtocolError('The browser is not waiting for an IDE handshake.', 409)
    }
    if (this.now() > this.handshakeExpiresAt) {
      this.expireHandshake()
      throw new IdeProtocolError('The pairing window expired.', 408)
    }
    if (!token || !tokensMatch(this.pairingToken, token)) {
      throw new IdeProtocolError('Invalid pairing token.', 401)
    }

    const session: ActiveSession = {
      id: this.mintToken(),
      token: this.mintToken(),
      clientName: client.trim() || 'ide',
      lastSeenAt: this.now()
    }
    this.session = session
    this.status = 'connected'
    this.pairingToken = null
    this.handshakeExpiresAt = null
    this.error = null
    this.emit()

    return {
      protocol: IDE_PROTOCOL,
      sessionId: session.id,
      sessionToken: session.token,
      expiresAt: session.lastSeenAt + this.sessionTimeoutMs
    }
  }

  requireSession(sessionToken: string): ActiveSession {
    this.refreshExpiry()
    if (!this.session || this.status !== 'connected') {
      if (this.error === 'The IDE session expired.') {
        throw new IdeProtocolError('The IDE session expired.', 408)
      }
      throw new IdeProtocolError('The IDE is not connected.', 409)
    }
    if (!sessionToken || !tokensMatch(this.session.token, sessionToken)) {
      throw new IdeProtocolError('Invalid session token.', 401)
    }
    if (this.now() - this.session.lastSeenAt > this.sessionTimeoutMs) {
      this.expireSession()
      throw new IdeProtocolError('The IDE session expired.', 408)
    }
    this.session.lastSeenAt = this.now()
    return this.session
  }

  publishBrowserPayload(payload: BrowserIdePayload): IdePublicState {
    this.refreshExpiry()
    if (this.status !== 'connected' || !this.session) {
      throw new IdeProtocolError('Connect an IDE before sending context.', 409)
    }
    this.browserPayload = payload
    this.session.lastSeenAt = this.now()
    this.emit()
    return this.getPublicState()
  }

  readBrowserPayload(sessionToken: string): BrowserIdePayload | null {
    this.requireSession(sessionToken)
    return this.browserPayload ? { ...this.browserPayload } : null
  }

  receiveIdeContext(sessionToken: string, context: IdeWorkspaceContext): IdePublicState {
    this.requireSession(sessionToken)
    this.ideContext = context
    this.emit()
    return this.getPublicState()
  }

  readIdeContext(sessionToken: string): IdeWorkspaceContext | null {
    this.requireSession(sessionToken)
    return this.ideContext ? { ...this.ideContext } : null
  }

  // For the main process only. Reading does not extend the session.
  getAssistantSource(): { sessionId: string; clientName: string; token: string; context: IdeWorkspaceContext } | null {
    this.refreshExpiry()
    if (this.status !== 'connected' || !this.session || !this.ideContext) {
      return null
    }
    return {
      sessionId: this.session.id,
      clientName: this.session.clientName,
      token: this.session.token,
      context: { ...this.ideContext }
    }
  }

  disconnect(sessionToken?: string): IdePublicState {
    this.refreshExpiry()
    if (sessionToken) {
      this.requireSession(sessionToken)
    }
    this.reset('disconnected')
    this.emit()
    return this.getPublicState()
  }

  private refreshExpiry(): void {
    if (this.status === 'waiting' && this.handshakeExpiresAt && this.now() > this.handshakeExpiresAt) {
      this.expireHandshake()
    }
    if (
      this.status === 'connected' &&
      this.session &&
      this.now() - this.session.lastSeenAt > this.sessionTimeoutMs
    ) {
      this.expireSession()
    }
  }

  private expireHandshake(): void {
    this.reset('error')
    this.error = 'The pairing window expired.'
    this.emit()
  }

  private expireSession(): void {
    this.reset('error')
    this.error = 'The IDE session expired.'
    this.emit()
  }

  private reset(status: IdeConnectionStatus): void {
    this.status = status
    this.pairingToken = null
    this.handshakeExpiresAt = null
    this.session = null
    this.ideContext = null
    this.browserPayload = null
    if (status !== 'error') {
      this.error = null
    }
  }

  private snapshot(): IdePublicState {
    return {
      status: this.status,
      protocol: IDE_PROTOCOL,
      companionUrl: this.companionUrl,
      pairingToken: this.status === 'waiting' ? this.pairingToken : null,
      handshakeExpiresAt: this.status === 'waiting' ? this.handshakeExpiresAt : null,
      sessionId: this.session?.id ?? null,
      clientName: this.session?.clientName ?? null,
      error: this.error,
      ideContext: this.ideContext ? { ...this.ideContext } : null,
      lastSentAt: this.browserPayload?.sentAt ?? null
    }
  }

  private emit(): void {
    const state = this.snapshot()
    for (const listener of this.listeners) {
      listener(state)
    }
  }
}
