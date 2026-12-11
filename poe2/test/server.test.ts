import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { parseAdvice } from '../server/llm.ts'
import { authorizeUrl } from '../server/oauth.ts'
import { parsePobCode } from '../shared/pob.ts'
import type { Character } from '../shared/types.ts'

const sample = readFileSync(new URL('../public/sample.pob.txt', import.meta.url), 'utf8')
let server: Server | null = null

async function listen(env: Record<string, string>, fetchImpl: typeof fetch = fetch) {
  const app = createApp({ env, fetchImpl, serveStatic: false })
  server = createServer((req, res) => {
    void app(req, res)
  })
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', () => resolve()))
  return (server.address() as AddressInfo).port
}

afterEach(async () => {
  const current = server
  server = null
  if (!current) return
  await new Promise<void>((resolve, reject) => current.close((error) => (error ? reject(error) : resolve())))
})

async function post(port: number, path: string, body: unknown) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: response.status, json: (await response.json()) as Record<string, unknown> }
}

describe('advisor server', () => {
  it('reports health and whether a model key is configured', async () => {
    const port = await listen({})
    const health = await fetch(`http://127.0.0.1:${port}/api/health`)
    expect(await health.json()).toEqual({ ok: true, service: 'poe2-advisor' })
    const config = await fetch(`http://127.0.0.1:${port}/api/config`)
    expect(await config.json()).toMatchObject({ llm: false, oauth: false, signedIn: false })
  })

  it('imports a pasted PoB code and returns deterministic advice without a model key', async () => {
    const port = await listen({})
    const imported = await post(port, '/api/import/pob', { code: sample })
    expect(imported.status).toBe(200)
    const character = imported.json.character as Character
    expect(character.ascendancy).toBe('Amazon')
    const advice = await post(port, '/api/advise', {
      goal: { text: 'clear speed budget', className: 'Huntress', ascendancy: 'Amazon', mainSkill: 'Lightning Spear', playstyle: 'Clear speed', budget: 'Budget' },
      character,
    })
    expect(advice.status).toBe(200)
    expect(advice.json.llmConfigured).toBe(false)
    expect(advice.json.llm).toBeNull()
    const findings = advice.json.deterministic as Array<{ id: string }>
    expect(findings.some((finding) => finding.id === 'resist-cold')).toBe(true)
    expect(findings.some((finding) => finding.id === 'empty-boots')).toBe(true)
  })

  it('explains a refused public profile and maps a successful one', async () => {
    const forbidden = await listen({}, async () => new Response(JSON.stringify({ error: { code: 6, message: 'Forbidden' } }), { status: 403, headers: { 'content-type': 'application/json' } }))
    const refused = await post(forbidden, '/api/import/account', { account: 'MissingAccount', character: 'Anyone' })
    expect(refused.status).toBe(403)
    expect(String(refused.json.error)).toMatch(/403/)
    expect(String(refused.json.error)).toMatch(/Path of Building/)

    await new Promise<void>((resolve, reject) => server?.close((error) => (error ? reject(error) : resolve())))
    server = null

    const ok = await listen({}, async (input) => {
      const url = String(input)
      if (url.includes('get-items')) {
        return Response.json({
          items: [{ inventoryId: 'Boots', name: 'Wind Steps', typeLine: 'Expert Boots', rarity: 'Rare', explicitMods: ['+30% to Cold Resistance'] }],
          character: { name: 'SpearAmazon', class: 'Amazon', level: 70, league: 'Standard' },
        })
      }
      if (url.includes('get-passive-skills')) return Response.json({ hashes: [1, 2, 3, 4] })
      return new Response('unexpected', { status: 500 })
    })
    const imported = await post(ok, '/api/import/account', { account: 'Player#1234', character: 'SpearAmazon' })
    expect(imported.status).toBe(200)
    const character = imported.json.character as Character
    expect(character.ascendancy).toBe('Amazon')
    expect(character.slots.find((slot) => slot.slot === 'Boots')?.name).toBe('Wind Steps')
    expect(character.passives.count).toBe(4)
    expect(character.stats).toEqual({})
  })

  it('returns a structured plan when a model key is set', async () => {
    const plan = {
      summary: 'Cap cold resistance, then fill the empty boots.',
      priorities: [{ title: 'Cold resistance', why: 'It is 42%.', action: 'Buy boots with cold resistance and life.' }],
      slots: [{ slot: 'Boots', weakness: 'Empty', target: 'Movement speed, life, and cold resistance' }],
      skills: [{ name: 'Lightning Spear', supports: ['Martial Tempo', 'Primal Armament'], why: 'Clear speed' }],
      defense: [{ check: 'Chaos resistance', status: '-15%', note: 'Get it above zero.' }],
    }
    const port = await listen({ LLM_API_KEY: 'test-key', LLM_MODEL: 'test-model' }, async (input) => {
      expect(String(input)).toContain('/chat/completions')
      return Response.json({ choices: [{ message: { content: `\`\`\`json\n${JSON.stringify(plan)}\n\`\`\`` } }] })
    })
    const character = await parsePobCode(sample)
    const advice = await post(port, '/api/advise', { goal: { text: 'budget clear' }, character })
    expect(advice.status).toBe(200)
    expect(advice.json.llmConfigured).toBe(true)
    expect(advice.json.llm).toMatchObject({ summary: plan.summary })
    const llm = advice.json.llm as { skills: Array<{ supports: string[] }> }
    expect(llm.skills[0]?.supports).toContain('Martial Tempo')
  })

  it('keeps OAuth behind configuration and builds the GGG authorize URL', async () => {
    const port = await listen({})
    const start = await fetch(`http://127.0.0.1:${port}/api/oauth/start`, { redirect: 'manual' })
    expect(start.status).toBe(503)
    const url = authorizeUrl(
      { GGG_CLIENT_ID: 'advisor', GGG_CLIENT_SECRET: 'secret', GGG_REDIRECT_URI: 'https://advisor.example/api/oauth/callback' },
      'state-token',
      'challenge-token',
    )
    const parsed = new URL(url)
    expect(parsed.origin).toBe('https://www.pathofexile.com')
    expect(parsed.pathname).toBe('/oauth/authorize')
    expect(parsed.searchParams.get('scope')).toContain('account:characters')
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256')
    expect(parsed.searchParams.get('redirect_uri')).toBe('https://advisor.example/api/oauth/callback')
    expect(parseAdvice(JSON.stringify({
      summary: 'Hello',
      priorities: [{ title: 'One', why: 'Because', action: 'Do it' }],
      slots: [],
      skills: [],
      defense: [],
    })).summary).toBe('Hello')
  })
})
