import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { evaluate } from '../shared/checks.ts'
import { parsePobXml } from '../shared/pob.ts'
import { sheetOf } from '../shared/stats.ts'
import type { Character } from '../shared/types.ts'

const xml = readFileSync(new URL('./fixtures/amazon.xml', import.meta.url), 'utf8')

describe('deterministic checks', () => {
  it('flags uncapped resists, empty slots, a low life pool, and a skill with no supports', () => {
    const character = parsePobXml(xml)
    const findings = evaluate(character, { text: 'clear speed', className: 'Huntress', ascendancy: 'Amazon', mainSkill: 'Lightning Spear', playstyle: 'Clear speed', budget: 'Budget' })
    const ids = findings.map((finding) => finding.id)
    expect(ids).toContain('resist-cold')
    expect(ids).toContain('resist-chaos')
    expect(ids).not.toContain('resist-fire')
    expect(ids).not.toContain('resist-lightning')
    expect(ids).toContain('empty-boots')
    expect(ids).toContain('empty-ring-2')
    expect(ids).toContain('pool-life')
    expect(ids).toContain('supports-herald-of-thunder')
    expect(ids.some((id) => id.startsWith('supports-lightning'))).toBe(false)
    expect(ids).not.toContain('goal-skill')
    expect(findings[0]?.severity).toBe('critical')
    expect(sheetOf(character).resistsFromGear).toBe(false)
  })

  it('adds resistances from gear when the import has no calculated sheet', () => {
    const character: Character = {
      source: 'account',
      className: 'Huntress',
      ascendancy: 'Amazon',
      level: 80,
      stats: {},
      skills: [],
      passives: { count: 0, hashes: [] },
      slots: [
        {
          slot: 'Ring 1',
          empty: false,
          name: 'Test Ring',
          implicits: [],
          explicits: ['+20% to Fire Resistance', '+10% to Cold Resistance', '+40 to maximum Life'],
          runes: [],
        },
        { slot: 'Boots', empty: true, implicits: [], explicits: [], runes: [] },
      ],
    }
    const sheet = sheetOf(character)
    expect(sheet.resistsFromGear).toBe(true)
    expect(sheet.fire).toBe(20)
    expect(sheet.cold).toBe(10)
    expect(sheet.lightning).toBe(0)
    expect(sheet.life).toBe(40)
    const findings = evaluate(character)
    expect(findings.some((finding) => finding.id === 'resist-lightning' && finding.detail.includes('gear mods only'))).toBe(true)
  })
})
