import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { evaluate } from '../shared/checks.ts'
import { characterFromGgg, characterListFromGgg } from '../shared/ggg.ts'
import { parsePobCode } from '../shared/pob.ts'
import { emptyGoal, type BuildGoal, type Character } from '../shared/types.ts'
import { cleanName, clientIp, cookieHeader, cookiesOf, HttpError, isSecure, readJson, sendJson, type Env } from './http.ts'
import { llmConfigured, writePlan } from './llm.ts'
import { apiGet, authorizeUrl, exchangeCode, oauthConfigured, pkce, refreshTokens, type TokenSet } from './oauth.ts'
import { importPublicAccount } from './publicImport.ts'

const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url))

export interface AppOptions {
  env?: Env
  fetchImpl?: typeof fetch
  staticRoot?: string
  serveStatic?: boolean
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
}

function allow(max: number) {
  const hits = new Map<string, number[]>()
  return (ip: string) => {
    const now = Date.now()
    const recent = (hits.get(ip) ?? []).filter((time) => now - time < 60_000)
    if (recent.length >= max) {
      hits.set(ip, recent)
      return false
    }
    recent.push(now)
    hits.set(ip, recent)
    return true
  }
}

function tokenCookies(tokens: TokenSet, secure: boolean): string[] {
  const cookies = [
    cookieHeader('poe2_access', tokens.accessToken, tokens.expiresIn, secure),
    cookieHeader('poe2_exp', String(Math.floor(Date.now() / 1000) + tokens.expiresIn), tokens.expiresIn, secure),
  ]
  if (tokens.refreshToken) cookies.push(cookieHeader('poe2_refresh', tokens.refreshToken, 60 * 60 * 24 * 90, secure))
  if (tokens.username) cookies.push(cookieHeader('poe2_user', tokens.username, 60 * 60 * 24 * 90, secure))
  return cookies
}

function clearCookies(secure: boolean): string[] {
  return ['poe2_access', 'poe2_refresh', 'poe2_exp', 'poe2_user', 'poe2_state', 'poe2_verifier'].map((name) => cookieHeader(name, '', 0, secure))
}

function goalFrom(value: unknown): BuildGoal {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const text = (key: keyof BuildGoal, max: number) => (typeof record[key] === 'string' ? (record[key] as string).slice(0, max) : '')
  return {
    text: text('text', 2000),
    className: text('className', 40),
    ascendancy: text('ascendancy', 40),
    mainSkill: text('mainSkill', 80),
    playstyle: text('playstyle', 40),
    budget: text('budget', 40),
  }
}

function asCharacter(value: unknown): Character {
  if (!value || typeof value !== 'object') throw new HttpError('Import a character before asking for a plan.', 400)
  const record = value as Character
  if (!Array.isArray(record.slots) || !Array.isArray(record.skills)) {
    throw new HttpError('Import a character before asking for a plan.', 400)
  }
  return {
    ...record,
    source: record.source || 'pob',
    stats: record.stats && typeof record.stats === 'object' ? record.stats : {},
    passives: record.passives && typeof record.passives === 'object' ? record.passives : { count: 0, hashes: [] },
    slots: record.slots,
    skills: record.skills,
  }
}

function safeFile(root: string, pathname: string): string | null {
  let decoded = pathname
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null
  }
  if (decoded.includes('\0')) return null
  const full = path.resolve(root, `.${decoded}`)
  const base = path.resolve(root)
  if (full !== base && !full.startsWith(base + path.sep)) return null
  return full
}

async function serveFile(req: IncomingMessage, res: ServerResponse, root: string, pathname: string, secure: boolean) {
  const target = pathname === '/' ? '/index.html' : pathname
  const file = safeFile(root, target)
  if (!file) {
    sendJson(res, 400, { error: 'Bad path.' }, secure)
    return
  }
  try {
    const info = await stat(file)
    if (!info.isFile()) throw new Error('directory')
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'
    const cache = target.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
    res.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; form-action 'self'",
    })
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    createReadStream(file).pipe(res)
  } catch {
    if (path.extname(target)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('Not found')
      return
    }
    const index = path.join(root, 'index.html')
    try {
      await stat(index)
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
        'Content-Security-Policy': "default-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; form-action 'self'",
      })
      if (req.method === 'HEAD') res.end()
      else createReadStream(index).pipe(res)
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('Not found')
    }
  }
}

export function createApp(options: AppOptions = {}) {
  const env = options.env ?? process.env
  const fetchImpl = options.fetchImpl ?? fetch
  const staticRoot = options.staticRoot ?? path.resolve(SERVER_DIR, '../dist')
  const serveStatic = options.serveStatic ?? process.env.NODE_ENV === 'production'
  const importLimit = allow(12)
  const adviseLimit = allow(8)

  async function bearer(req: IncomingMessage, secure: boolean): Promise<{ accessToken: string; username?: string; cookies: string[] }> {
    const jar = cookiesOf(req.headers.cookie)
    const exp = Number(jar.poe2_exp || 0)
    if (jar.poe2_access && exp > Date.now() / 1000 + 30) {
      return { accessToken: jar.poe2_access, username: jar.poe2_user, cookies: [] }
    }
    if (!jar.poe2_refresh) throw new HttpError('Sign in with Path of Exile first.', 401)
    const next = await refreshTokens(env, jar.poe2_refresh, fetchImpl)
    return { accessToken: next.accessToken, username: next.username || jar.poe2_user, cookies: tokenCookies(next, secure) }
  }

  return async function handle(req: IncomingMessage, res: ServerResponse) {
    const secure = isSecure(req)
    try {
      const url = new URL(req.url || '/', 'http://localhost')
      const pathname = url.pathname

      if (pathname === '/api/health' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, service: 'poe2-advisor' }, secure)
        return
      }

      if (pathname === '/api/config' && req.method === 'GET') {
        const jar = cookiesOf(req.headers.cookie)
        sendJson(
          res,
          200,
          {
            llm: llmConfigured(env),
            oauth: oauthConfigured(env),
            signedIn: Boolean(jar.poe2_access || jar.poe2_refresh),
            account: jar.poe2_user || undefined,
          },
          secure,
        )
        return
      }

      if (pathname === '/api/import/pob' && req.method === 'POST') {
        if (!importLimit(clientIp(req))) throw new HttpError('Too many imports. Wait a minute and try again.', 429)
        const body = (await readJson(req, 1_500_000)) as { code?: unknown }
        if (typeof body.code !== 'string') throw new HttpError('Paste a Path of Building code.', 400)
        const character = await parsePobCode(body.code)
        sendJson(res, 200, { character }, secure)
        return
      }

      if (pathname === '/api/import/account' && req.method === 'POST') {
        if (!importLimit(clientIp(req))) throw new HttpError('Too many imports. Wait a minute and try again.', 429)
        const body = (await readJson(req, 16_000)) as { account?: unknown; character?: unknown }
        const account = cleanName(body.account, 'account name', 64)
        const character = body.character == null || body.character === '' ? undefined : cleanName(body.character, 'character name', 32)
        const result = await importPublicAccount(env, account, character, fetchImpl)
        sendJson(res, 200, result, secure)
        return
      }

      if (pathname === '/api/advise' && req.method === 'POST') {
        if (!adviseLimit(clientIp(req))) throw new HttpError('Too many plans. Wait a minute and try again.', 429)
        const body = (await readJson(req, 1_500_000)) as { goal?: unknown; character?: unknown }
        const character = asCharacter(body.character)
        const goal = { ...emptyGoal(), ...goalFrom(body.goal) }
        const deterministic = evaluate(character, goal)
        const plan = await writePlan(env, goal, character, deterministic, fetchImpl)
        sendJson(res, 200, { deterministic, ...plan }, secure)
        return
      }

      if (pathname === '/api/oauth/start' && req.method === 'GET') {
        const { verifier, challenge, state } = pkce()
        const location = authorizeUrl(env, state, challenge)
        res.writeHead(302, {
          Location: location,
          'Cache-Control': 'no-store',
          'Set-Cookie': [cookieHeader('poe2_state', state, 600, secure), cookieHeader('poe2_verifier', verifier, 600, secure)],
        })
        res.end()
        return
      }

      if (pathname === '/api/oauth/callback' && req.method === 'GET') {
        const jar = cookiesOf(req.headers.cookie)
        const oauthError = url.searchParams.get('error_description') || url.searchParams.get('error')
        if (oauthError) {
          res.writeHead(302, { Location: `/?oauth_error=${encodeURIComponent(oauthError.slice(0, 180))}`, 'Cache-Control': 'no-store' })
          res.end()
          return
        }
        const code = url.searchParams.get('code')
        const state = url.searchParams.get('state')
        if (!code || !state || state !== jar.poe2_state || !jar.poe2_verifier) {
          res.writeHead(302, {
            Location: `/?oauth_error=${encodeURIComponent('Sign-in expired before Path of Exile redirected back. Try again.')}`,
            'Cache-Control': 'no-store',
          })
          res.end()
          return
        }
        const tokens = await exchangeCode(env, code, jar.poe2_verifier, fetchImpl)
        res.writeHead(302, {
          Location: '/?oauth=1',
          'Cache-Control': 'no-store',
          'Set-Cookie': [...tokenCookies(tokens, secure), cookieHeader('poe2_state', '', 0, secure), cookieHeader('poe2_verifier', '', 0, secure)],
        })
        res.end()
        return
      }

      if (pathname === '/api/oauth/logout' && req.method === 'POST') {
        sendJson(res, 200, { ok: true }, secure, clearCookies(secure))
        return
      }

      if (pathname === '/api/oauth/characters' && req.method === 'GET') {
        if (!importLimit(clientIp(req))) throw new HttpError('Too many imports. Wait a minute and try again.', 429)
        const auth = await bearer(req, secure)
        let payload: unknown
        let cookies = auth.cookies
        try {
          payload = await apiGet(env, '/character/poe2', auth.accessToken, fetchImpl)
        } catch (error) {
          if (!(error instanceof HttpError) || error.status !== 401) throw error
          const jar = cookiesOf(req.headers.cookie)
          if (!jar.poe2_refresh) throw error
          const next = await refreshTokens(env, jar.poe2_refresh, fetchImpl)
          cookies = tokenCookies(next, secure)
          payload = await apiGet(env, '/character/poe2', next.accessToken, fetchImpl)
        }
        sendJson(res, 200, { characters: characterListFromGgg(payload) }, secure, cookies)
        return
      }

      if (pathname === '/api/oauth/character' && req.method === 'GET') {
        if (!importLimit(clientIp(req))) throw new HttpError('Too many imports. Wait a minute and try again.', 429)
        const name = cleanName(url.searchParams.get('name'), 'character name', 32)
        const auth = await bearer(req, secure)
        const load = (token: string) => apiGet(env, `/character/poe2/${encodeURIComponent(name)}`, token, fetchImpl)
        let payload: unknown
        let cookies = auth.cookies
        let username = auth.username
        try {
          payload = await load(auth.accessToken)
        } catch (error) {
          if (!(error instanceof HttpError) || error.status !== 401) throw error
          const jar = cookiesOf(req.headers.cookie)
          if (!jar.poe2_refresh) throw error
          const next = await refreshTokens(env, jar.poe2_refresh, fetchImpl)
          cookies = tokenCookies(next, secure)
          username = next.username || username
          payload = await load(next.accessToken)
        }
        if (payload && typeof payload === 'object' && 'character' in payload && (payload as { character: unknown }).character == null) {
          throw new HttpError('That character was not found on this account.', 404)
        }
        sendJson(res, 200, { character: characterFromGgg(payload, 'oauth', username) }, secure, cookies)
        return
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'That API route does not exist.' }, secure)
        return
      }

      if (serveStatic && (req.method === 'GET' || req.method === 'HEAD')) {
        await serveFile(req, res, staticRoot, pathname, secure)
        return
      }

      sendJson(res, 404, { error: 'Not found.' }, secure)
    } catch (error) {
      if (res.headersSent) return
      if (error instanceof HttpError) {
        sendJson(res, error.status, { error: error.message }, secure)
        return
      }
      console.error('poe2-advisor', error instanceof Error ? error.message : error)
      sendJson(res, 500, { error: 'Something went wrong on the server.' }, secure)
    }
  }
}
