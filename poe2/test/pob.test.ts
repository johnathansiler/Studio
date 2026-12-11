import { deflateRawSync, deflateSync, gzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { decodePob, parsePobCode, parsePobXml } from '../shared/pob.ts'

const xml = readFileSync(new URL('./fixtures/amazon.xml', import.meta.url), 'utf8')
const sample = readFileSync(new URL('../public/sample.pob.txt', import.meta.url), 'utf8')

function codeFrom(bytes: Buffer): string {
  return bytes.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

describe('Path of Building codes', () => {
  it('decodes a zlib PoB2 export into gear, gems, and stats', async () => {
    const fromCode = await parsePobCode(sample)
    const fromXml = parsePobXml(xml)
    expect(fromCode.className).toBe('Huntress')
    expect(fromCode.ascendancy).toBe('Amazon')
    expect(fromCode.level).toBe(88)
    expect(fromCode.stats.ColdResist).toBe(42)
    expect(fromCode.stats.ChaosResist).toBe(-15)
    expect(fromCode.stats.Life).toBe(2800)
    expect(fromCode.passives.count).toBe(4)
    expect(fromCode.passives.treeUrl).toContain('pathofexile2.com')

    const spear = fromCode.slots.find((slot) => slot.slot === 'Weapon 1')
    expect(spear?.name).toBe('Storm Skewer')
    expect(spear?.base).toBe('Expert Spear')
    expect(spear?.rarity).toBe('Rare')
    expect(spear?.explicits).toContain('+35% to Lightning Resistance')

    const gloves = fromCode.slots.find((slot) => slot.slot === 'Gloves')
    expect(gloves?.corrupted).toBe(true)
    expect(gloves?.implicits).toContain('+15% increased Attack Speed')

    const boots = fromCode.slots.find((slot) => slot.slot === 'Boots')
    const ring = fromCode.slots.find((slot) => slot.slot === 'Ring 2')
    expect(boots?.empty).toBe(true)
    expect(ring?.empty).toBe(true)

    const main = fromCode.skills[0]
    expect(main?.gems.map((gem) => gem.name)).toEqual(['Lightning Spear', 'Primal Armament', 'Lightning Infusion'])
    expect(main?.gems.filter((gem) => gem.support).map((gem) => gem.name)).toEqual(['Primal Armament', 'Lightning Infusion'])
    const herald = fromCode.skills[1]
    expect(herald?.gems).toHaveLength(1)
    expect(herald?.gems[0]?.support).toBe(false)

    expect(fromXml.stats).toEqual(fromCode.stats)
    expect(fromXml.slots.map((slot) => slot.slot)).toEqual(fromCode.slots.map((slot) => slot.slot))
  })

  it('accepts gzip and raw deflate wrappers as well as the zlib wrapper PoB writes', async () => {
    const source = Buffer.from(xml)
    const zlibCode = codeFrom(deflateSync(source))
    const gzipCode = codeFrom(gzipSync(source))
    const rawCode = codeFrom(deflateRawSync(source))
    for (const code of [zlibCode, gzipCode, rawCode]) {
      const decoded = await decodePob(code)
      expect(decoded).toContain('ascendClassName="Amazon"')
    }
    const padded = deflateSync(source).toString('base64').replace(/\+/g, '-').replace(/\//g, '_')
    expect((await parsePobCode(`  ${padded}\n`)).ascendancy).toBe('Amazon')
  })

  it('rejects links and garbage with a useful error', async () => {
    await expect(parsePobCode('https://pobb.in/abc')).rejects.toThrow(/export code/)
    await expect(parsePobCode('this is not a build code at all')).rejects.toThrow(/Path of Building/)
    await expect(parsePobCode('')).rejects.toThrow(/Paste/)
  })
})
