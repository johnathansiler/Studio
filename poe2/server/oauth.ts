import { createHash, randomBytes } from 'node:crypto'
import { errorText, HttpError, type Env } from './http.ts'

const AUTHORIZE = 'https://www.pathofexile.com/oauth/authorize'
const TOKEN = 'https://www.pathofexile.com/oauth/token'
const API = 'https://api.pathofexile.com'

export function oauthConfigured(env: Env): boolean {
  return Boolean(env.GGG_CLIENT_ID && env.GGG_CLIENT_SECRET && env.GGG_REDIRECT_URI)
}

export function oauthUserAgent(env: Env): string {
  const contact = env.GGG_CONTACT || 'unset'
  return `OAuth ${env.GGG_CLIENT_ID}/0.1.0 (contact: ${contact})`
}

export function pkce(): { verifier: string; challenge: string; state: string } {
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const state = randomBytes(16).toString('base64url')
  return { verifier, challenge, state }
}

export function authorizeUrl(env: Env, state: string, challenge: string): string {
  if (!oauthConfigured(env)) {
    throw new HttpError('OAuth is not configured. Set GGG_CLIENT_ID, GGG_CLIENT_SECRET, and GGG_REDIRECT_URI. See the README.', 503)
  }
  const url = new URL(AUTHORIZE)
  url.searchParams.set('client_id', env.GGG_CLIENT_ID || '')
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', 'account:profile account:characters')
  url.searchParams.set('state', state)
  url.searchParams.set('redirect_uri', env.GGG_REDIRECT_URI || '')
  url.searchParams.set('code_challenge', challenge)
  url.searchParams.set('code_challenge_method', 'S256')
  return url.toString()
}

export interface TokenSet {
  accessToken: string
  refreshToken?: string
  expiresIn: number
  username?: string
}

async function postToken(env: Env, body: URLSearchParams, fetchImpl: typeof fetch): Promise<TokenSet> {
  let response: Response
  try {
    response = await fetchImpl(TOKEN, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        'User-Agent': oauthUserAgent(env),
      },
      body,
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    throw new HttpError('Could not reach the Path of Exile sign-in service.', 502)
  }
  const payload = (await response.json().catch(() => null)) as unknown
  if (!response.ok) {
    throw new HttpError(errorText(payload, `Path of Exile refused the sign-in exchange (HTTP ${response.status}).`), 502)
  }
  const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
  if (typeof record.access_token !== 'string' || !record.access_token) {
    throw new HttpError('Path of Exile did not return an access token.', 502)
  }
  const expires = typeof record.expires_in === 'number' && record.expires_in > 0 ? record.expires_in : 60 * 60 * 24
  return {
    accessToken: record.access_token,
    refreshToken: typeof record.refresh_token === 'string' ? record.refresh_token : undefined,
    expiresIn: expires,
    username: typeof record.username === 'string' ? record.username : undefined,
  }
}

export function exchangeCode(env: Env, code: string, verifier: string, fetchImpl: typeof fetch): Promise<TokenSet> {
  const body = new URLSearchParams({
    client_id: env.GGG_CLIENT_ID || '',
    client_secret: env.GGG_CLIENT_SECRET || '',
    grant_type: 'authorization_code',
    code,
    redirect_uri: env.GGG_REDIRECT_URI || '',
    scope: 'account:profile account:characters',
    code_verifier: verifier,
  })
  return postToken(env, body, fetchImpl)
}

export function refreshTokens(env: Env, refreshToken: string, fetchImpl: typeof fetch): Promise<TokenSet> {
  const body = new URLSearchParams({
    client_id: env.GGG_CLIENT_ID || '',
    client_secret: env.GGG_CLIENT_SECRET || '',
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  })
  return postToken(env, body, fetchImpl)
}

export async function apiGet(env: Env, path: string, accessToken: string, fetchImpl: typeof fetch): Promise<unknown> {
  let response: Response
  try {
    response = await fetchImpl(`${API}${path}`, {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
        'User-Agent': oauthUserAgent(env),
      },
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    throw new HttpError('Could not reach the Path of Exile API.', 502)
  }
  const payload = (await response.json().catch(() => null)) as unknown
  if (response.status === 401) throw new HttpError('Path of Exile sign-in expired. Sign in again.', 401)
  if (response.status === 403) {
    throw new HttpError('This sign-in is missing the account:characters permission. Register that scope and sign in again.', 403)
  }
  if (response.status === 404) throw new HttpError('That character was not found on this account.', 404)
  if (response.status === 429) throw new HttpError('Path of Exile rate limited this request. Wait a moment and try again.', 429)
  if (!response.ok) throw new HttpError(errorText(payload, `Path of Exile returned HTTP ${response.status}.`), 502)
  return payload
}
