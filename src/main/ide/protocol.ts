import type { IdeWorkspaceContext } from '../../shared/ide'
import { IDE_BODY_LIMIT } from '../../shared/ide'
import { IdeProtocolError } from './session'

export function readBearerToken(header: string | undefined): string {
  if (!header) {
    return ''
  }
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim())
  return match?.[1] ?? ''
}

export function parseJsonBody(raw: string): Record<string, unknown> {
  if (raw.length > IDE_BODY_LIMIT) {
    throw new IdeProtocolError('The request body is too large.', 413)
  }
  if (!raw.trim()) {
    throw new IdeProtocolError('The request body must be JSON.', 400)
  }
  try {
    const value = JSON.parse(raw) as unknown
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new IdeProtocolError('The request body must be a JSON object.', 400)
    }
    return value as Record<string, unknown>
  } catch (error) {
    if (error instanceof IdeProtocolError) {
      throw error
    }
    throw new IdeProtocolError('The request body must be JSON.', 400)
  }
}

export function readHandshakeBody(body: Record<string, unknown>): {
  protocol: string
  token: string
  client: string
} {
  return {
    protocol: typeof body.protocol === 'string' ? body.protocol : '',
    token: typeof body.token === 'string' ? body.token : '',
    client: typeof body.client === 'string' ? body.client : 'ide'
  }
}

export function readIdeContext(
  body: Record<string, unknown>,
  redact: (context: IdeWorkspaceContext) => IdeWorkspaceContext = (context) => context
): IdeWorkspaceContext {
  const text = (value: unknown): string => (typeof value === 'string' ? value : '')
  // Redaction runs first so clipping cannot leave part of a secret behind.
  const context = redact({
    workspace: text(body.workspace),
    file: text(body.file),
    selection: text(body.selection),
    notes: text(body.notes)
  })
  return {
    workspace: clip(context.workspace, 300),
    file: clip(context.file, 500),
    selection: clip(context.selection, 4000),
    notes: clip(context.notes, 2000)
  }
}

export function isLoopbackOrigin(origin: string | undefined): boolean {
  if (!origin) {
    return true
  }
  try {
    const url = new URL(origin)
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      (url.hostname === '127.0.0.1' || url.hostname === 'localhost')
    )
  } catch {
    return false
  }
}

function clip(value: unknown, limit: number): string {
  const text = typeof value === 'string' ? value.trim() : ''
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
}
