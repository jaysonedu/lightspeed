import { randomBytes, timingSafeEqual } from 'node:crypto'

export function createToken(bytes = 24): string {
  return randomBytes(bytes).toString('base64url')
}

export function tokensMatch(expected: string, actual: string): boolean {
  const left = Buffer.from(expected)
  const right = Buffer.from(actual)
  if (left.length !== right.length) {
    return false
  }
  return timingSafeEqual(left, right)
}
