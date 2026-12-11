import type { AccountCharacter, AdviceResponse, AppConfig, BuildGoal, Character } from '../shared/types.ts'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  })
  const body = (await response.json().catch(() => null)) as { error?: string } | T | null
  if (!response.ok) {
    const message = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string' ? body.error : `Request failed (${response.status}).`
    throw new Error(message)
  }
  return body as T
}

export async function getConfig(): Promise<AppConfig> {
  try {
    return await request<AppConfig>('/api/config')
  } catch {
    return { llm: false, oauth: false, signedIn: false }
  }
}

export function importAccount(account: string, character?: string): Promise<{ characters?: AccountCharacter[]; character?: Character }> {
  return request('/api/import/account', { method: 'POST', body: JSON.stringify({ account, character }) })
}

export function advise(goal: BuildGoal, character: Character, signal?: AbortSignal): Promise<AdviceResponse> {
  return request('/api/advise', { method: 'POST', body: JSON.stringify({ goal, character }), signal })
}

export function oauthCharacters(): Promise<{ characters: AccountCharacter[] }> {
  return request('/api/oauth/characters')
}

export function oauthCharacter(name: string): Promise<{ character: Character }> {
  return request(`/api/oauth/character?name=${encodeURIComponent(name)}`)
}

export function logout(): Promise<{ ok: boolean }> {
  return request('/api/oauth/logout', { method: 'POST' })
}
