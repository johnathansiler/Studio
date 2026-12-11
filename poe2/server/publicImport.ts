import { characterFromGgg, characterListFromGgg, mergePassives } from '../shared/ggg.ts'
import type { AccountCharacter, Character } from '../shared/types.ts'
import { HttpError, type Env } from './http.ts'

const SITE = 'https://www.pathofexile.com'

export function publicUserAgent(env: Env): string {
  const contact = env.GGG_CONTACT || 'unset'
  return `PoE2BuildAdvisor/0.1.0 (contact: ${contact})`
}

function windowUrl(path: string, account: string, character?: string): URL {
  const url = new URL(path, SITE)
  url.searchParams.set('accountName', account)
  url.searchParams.set('realm', 'poe2')
  if (character) url.searchParams.set('character', character)
  return url
}

async function getWindow(url: URL, env: Env, fetchImpl: typeof fetch): Promise<unknown> {
  let response: Response
  try {
    response = await fetchImpl(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': publicUserAgent(env),
      },
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    throw new HttpError('Could not reach pathofexile.com. Try again shortly.', 502)
  }
  const text = await response.text()
  let body: unknown = text
  if (text) {
    try {
      body = JSON.parse(text) as unknown
    } catch {
      body = text
    }
  }
  if (response.status === 401 || response.status === 403) {
    throw new HttpError(
      'Path of Exile refused this lookup (403 Forbidden). The profile is private, the account name is wrong, or anonymous character-window access is blocked. Use a Path of Building code, or OAuth if it is configured.',
      403,
    )
  }
  if (response.status === 404) throw new HttpError('That account or character was not found.', 404)
  if (response.status === 429) {
    const retry = response.headers.get('retry-after')
    throw new HttpError(
      retry ? `Path of Exile rate limited this lookup. Try again in ${retry} seconds.` : 'Path of Exile rate limited this lookup. Wait a moment and try again.',
      429,
    )
  }
  if (!response.ok) throw new HttpError(`Path of Exile returned HTTP ${response.status} for the character lookup.`, 502)
  if (typeof body === 'string' || body === false || body == null) {
    throw new HttpError('Path of Exile did not return character data. The lookup was refused or blocked.', 502)
  }
  return body
}

export async function importPublicAccount(
  env: Env,
  account: string,
  character: string | undefined,
  fetchImpl: typeof fetch,
): Promise<{ characters?: AccountCharacter[]; character?: Character }> {
  if (!character) {
    const body = await getWindow(windowUrl('/character-window/get-characters', account), env, fetchImpl)
    const characters = characterListFromGgg(body)
    if (characters.length === 0) {
      throw new HttpError('That account has no public Path of Exile 2 characters.', 404)
    }
    return { characters }
  }

  const items = await getWindow(windowUrl('/character-window/get-items', account, character), env, fetchImpl)
  let passives: unknown = null
  let note: string | undefined
  try {
    passives = await getWindow(windowUrl('/character-window/get-passive-skills', account, character), env, fetchImpl)
  } catch (error) {
    if (error instanceof HttpError && (error.status === 403 || error.status === 401)) throw error
    note = error instanceof Error ? 'Passive tree could not be loaded.' : 'Passive tree could not be loaded.'
  }
  const built = characterFromGgg(items, 'account', account)
  if (!built.name) built.name = character
  return { character: mergePassives(built, passives, note) }
}
