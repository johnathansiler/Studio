import type { IncomingMessage, ServerResponse } from 'node:http'

export class HttpError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'HttpError'
    this.status = status
  }
}

export type Env = Record<string, string | undefined>

export function sendJson(res: ServerResponse, status: number, body: unknown, secure: boolean, cookies: string[] = []) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; form-action 'self'",
    ...(secure ? { 'Strict-Transport-Security': 'max-age=15552000' } : {}),
    ...(cookies.length ? { 'Set-Cookie': cookies } : {}),
  })
  res.end(payload)
}

export function isSecure(req: IncomingMessage): boolean {
  const proto = req.headers['x-forwarded-proto']
  if (typeof proto === 'string') return proto.split(',')[0]?.trim() === 'https'
  return false
}

export function clientIp(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0]?.trim() || 'local'
  return req.socket.remoteAddress || 'local'
}

export function cookiesOf(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {}
  if (!header) return cookies
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq <= 0) continue
    const key = part.slice(0, eq).trim()
    const raw = part.slice(eq + 1).trim()
    try {
      cookies[key] = decodeURIComponent(raw)
    } catch {
      cookies[key] = raw
    }
  }
  return cookies
}

export function cookieHeader(name: string, value: string, maxAge: number, secure: boolean): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', `Max-Age=${maxAge}`, 'SameSite=Lax', 'HttpOnly']
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

export function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        reject(new HttpError('That upload is too large.', 413))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', () => reject(new HttpError('The upload was interrupted.', 400)))
  })
}

export async function readJson(req: IncomingMessage, limit: number): Promise<unknown> {
  const text = await readBody(req, limit)
  if (!text.trim()) return {}
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new HttpError('The request was not valid JSON.', 400)
  }
}

export function errorText(body: unknown, fallback: string): string {
  if (!body || typeof body !== 'object') return fallback
  const record = body as Record<string, unknown>
  if (typeof record.error_description === 'string') return record.error_description.slice(0, 240)
  if (typeof record.error === 'string') return record.error.slice(0, 240)
  if (record.error && typeof record.error === 'object') {
    const message = (record.error as { message?: unknown }).message
    if (typeof message === 'string') return message.slice(0, 240)
  }
  return fallback
}

export function cleanName(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string') throw new HttpError(`Enter a ${label}.`, 400)
  const name = value.trim()
  if (name.length < 1 || name.length > max || /[\u0000-\u001f\\/]/.test(name)) {
    throw new HttpError(`That ${label} does not look valid.`, 400)
  }
  return name
}
