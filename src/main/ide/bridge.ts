import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import {
  DEFAULT_REQUEST_TIMEOUT_MS,
  IDE_BODY_LIMIT,
  IDE_LOOPBACK_HOST,
  IDE_PROTOCOL,
  type IdePublicState
} from '../../shared/ide'
import { redactIdeContext } from '../context/ide-context'
import { COMPANION_HTML, COMPANION_JS } from './companion-page'
import {
  isLoopbackOrigin,
  parseJsonBody,
  readBearerToken,
  readHandshakeBody,
  readIdeContext
} from './protocol'
import { IdeProtocolError, IdeSession, type IdeSessionOptions } from './session'

export type IdeBridgeOptions = IdeSessionOptions & {
  host?: string
  port?: number
  requestTimeoutMs?: number
  secrets?: () => readonly string[]
}

export class IdeBridge {
  readonly session: IdeSession
  private server: Server | null = null
  private port = 0
  private readonly host: string
  private readonly requestedPort: number
  private readonly requestTimeoutMs: number
  private readonly secrets: () => readonly string[]

  constructor(options: IdeBridgeOptions = {}) {
    this.session = new IdeSession(options)
    this.host = options.host ?? IDE_LOOPBACK_HOST
    this.requestedPort = options.port ?? 0
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
    this.secrets = options.secrets ?? (() => [])
  }

  getPublicState(): IdePublicState {
    return this.session.getPublicState()
  }

  async start(): Promise<IdePublicState> {
    if (!this.server) {
      await this.listen()
    }
    this.session.setCompanionUrl(this.companionUrl())
    return this.session.beginPairing()
  }

  companionUrl(): string | null {
    return this.port ? `http://${this.host}:${this.port}/ide` : null
  }

  async stop(): Promise<void> {
    const server = this.server
    this.server = null
    this.port = 0
    this.session.setCompanionUrl(null)
    if (!server) {
      return
    }
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
      server.closeAllConnections()
    })
  }

  private listen(): Promise<void> {
    return new Promise((resolve, reject) => {
      const server = createServer((request, response) => {
        void this.handle(request, response)
      })
      server.on('error', reject)
      server.listen(this.requestedPort, this.host, () => {
        const address = server.address()
        if (!address || typeof address === 'string') {
          reject(new Error('The IDE bridge did not bind a TCP port.'))
          return
        }
        this.server = server
        this.port = address.port
        resolve()
      })
    })
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const origin = typeof request.headers.origin === 'string' ? request.headers.origin : undefined
    if (!isLoopbackOrigin(origin)) {
      this.write(response, 403, { error: 'The IDE bridge accepts local origins only.' }, origin)
      return
    }

    if (request.method === 'OPTIONS') {
      this.write(response, 204, null, origin)
      return
    }

    try {
      const url = new URL(request.url ?? '/', `http://${this.host}`)
      if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/ide')) {
        this.writeHtml(response, COMPANION_HTML, origin)
        return
      }
      if (request.method === 'GET' && url.pathname === '/ide.js') {
        this.writeJs(response, COMPANION_JS, origin)
        return
      }
      if (request.method === 'GET' && url.pathname === '/v1/status') {
        const state = this.session.getPublicState()
        this.write(
          response,
          200,
          {
            protocol: IDE_PROTOCOL,
            status: state.status,
            clientName: state.clientName,
            error: state.error
          },
          origin
        )
        return
      }
      if (request.method === 'POST' && url.pathname === '/v1/handshake') {
        const body = readHandshakeBody(parseJsonBody(await this.readBody(request)))
        this.write(response, 200, this.session.handshake(body.token, body.client, body.protocol), origin)
        return
      }

      const sessionToken = readBearerToken(
        typeof request.headers.authorization === 'string' ? request.headers.authorization : undefined
      )

      if (request.method === 'POST' && url.pathname === '/v1/disconnect') {
        await this.readBody(request)
        this.session.disconnect(sessionToken)
        this.write(response, 200, { ok: true }, origin)
        return
      }
      if (request.method === 'GET' && url.pathname === '/v1/browser') {
        this.write(response, 200, this.session.readBrowserPayload(sessionToken) ?? { preview: '' }, origin)
        return
      }
      if (request.method === 'POST' && url.pathname === '/v1/ide-context') {
        const body = parseJsonBody(await this.readBody(request))
        const { id, token } = this.session.requireSession(sessionToken)
        const context = readIdeContext(body, (raw) => redactIdeContext(raw, [...this.secrets(), token, id]))
        this.session.receiveIdeContext(sessionToken, context)
        this.write(response, 200, { ok: true }, origin)
        return
      }
      if (request.method === 'GET' && url.pathname === '/v1/ide-context') {
        this.write(response, 200, this.session.readIdeContext(sessionToken) ?? {}, origin)
        return
      }

      this.write(response, 404, { error: 'Unknown IDE bridge route.' }, origin)
    } catch (error) {
      if (error instanceof IdeProtocolError) {
        this.write(response, error.status, { error: error.message }, origin)
        return
      }
      this.write(response, 500, { error: 'The IDE bridge request failed.' }, origin)
    }
  }

  private readBody(request: IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = []
      let size = 0
      let settled = false
      const settle = (callback: () => void): void => {
        if (settled) {
          return
        }
        settled = true
        clearTimeout(timer)
        callback()
      }
      const timer = setTimeout(() => {
        settle(() => reject(new IdeProtocolError('The IDE bridge request timed out.', 408)))
      }, this.requestTimeoutMs)

      request.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > IDE_BODY_LIMIT) {
          settle(() => reject(new IdeProtocolError('The request body is too large.', 413)))
          request.destroy()
          return
        }
        chunks.push(chunk)
      })
      request.on('end', () => {
        settle(() => resolve(Buffer.concat(chunks).toString('utf8')))
      })
      request.on('error', (error) => {
        settle(() => reject(error))
      })
    })
  }

  private write(response: ServerResponse, status: number, body: unknown, origin?: string): void {
    const headers: Record<string, string> = {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store'
    }
    this.applyCors(headers, origin)
    response.writeHead(status, headers)
    response.end(body == null ? '' : JSON.stringify(body))
  }

  private writeHtml(response: ServerResponse, html: string, origin?: string): void {
    const headers: Record<string, string> = {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store'
    }
    this.applyCors(headers, origin)
    response.writeHead(200, headers)
    response.end(html)
  }

  private writeJs(response: ServerResponse, script: string, origin?: string): void {
    const headers: Record<string, string> = {
      'content-type': 'text/javascript; charset=utf-8',
      'cache-control': 'no-store'
    }
    this.applyCors(headers, origin)
    response.writeHead(200, headers)
    response.end(script)
  }

  private applyCors(headers: Record<string, string>, origin?: string): void {
    if (origin && isLoopbackOrigin(origin)) {
      headers['access-control-allow-origin'] = origin
      headers['access-control-allow-headers'] = 'authorization, content-type'
      headers['access-control-allow-methods'] = 'GET, POST, OPTIONS'
      headers.vary = 'Origin'
    }
  }
}
