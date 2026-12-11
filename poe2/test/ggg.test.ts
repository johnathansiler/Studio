import { describe, expect, it } from 'vitest'
import { characterFromGgg, characterListFromGgg, mergePassives } from '../shared/ggg.ts'

describe('GGG character payloads', () => {
  it('maps an official character, including PoE2 skills and passive hashes', () => {
    const character = characterFromGgg(
      {
        character: {
          name: 'SpearAmazon',
          class: 'Amazon',
          level: 90,
          league: 'Standard',
          equipment: [
            {
              inventoryId: 'Weapon',
              name: 'Storm Skewer',
              typeLine: 'Expert Spear',
              rarity: 'Rare',
              ilvl: 82,
              explicitMods: [{ description: '+35% to Lightning Resistance' }],
            },
            {
              inventoryId: 'Helm',
              name: '',
              typeLine: 'Expert Hood',
              frameType: 2,
              explicitMods: ['+40 to maximum Life'],
            },
          ],
          skills: [
            {
              typeLine: 'Lightning Spear',
              properties: [
                { name: 'Level', values: [['19', 0]] },
                { name: 'Quality', values: [['+20%', 1]] },
              ],
              socketedItems: [{ typeLine: 'Primal Armament', support: true, properties: [{ name: 'Level', values: [['18', 0]] }] }],
            },
          ],
          passives: { hashes: [11, 22, 33], specialisations: { set1: [1], set2: [], set3: [2, 3] } },
        },
      },
      'oauth',
      'Player#1234',
    )
    expect(character.name).toBe('SpearAmazon')
    expect(character.className).toBe('Huntress')
    expect(character.ascendancy).toBe('Amazon')
    expect(character.level).toBe(90)
    expect(character.slots.find((slot) => slot.slot === 'Weapon 1')?.name).toBe('Storm Skewer')
    expect(character.slots.find((slot) => slot.slot === 'Helmet')?.name).toBe('Expert Hood')
    expect(character.slots.find((slot) => slot.slot === 'Boots')?.empty).toBe(true)
    expect(character.skills[0]?.gems.map((gem) => [gem.name, gem.support])).toEqual([
      ['Lightning Spear', false],
      ['Primal Armament', true],
    ])
    expect(character.passives.count).toBe(3)
    expect(character.passives.specialisations).toEqual({ set1: 1, set2: 0, set3: 2 })
  })

  it('reads a public character-window item list and a separate passive payload', () => {
    const listed = characterListFromGgg([{ name: 'SpearAmazon', class: 'Amazon', level: 90, league: 'Standard' }])
    expect(listed).toEqual([{ name: 'SpearAmazon', className: 'Amazon', level: 90, league: 'Standard' }])
    const character = mergePassives(
      characterFromGgg(
        {
          items: [
            { inventoryId: 'Flask', x: 0, typeLine: 'Life Flask', rarity: 'Magic', explicitMods: ['25% increased Recovery rate'] },
            { inventoryId: 'Flask', x: 2, typeLine: 'Thawing Charm', rarity: 'Magic', explicitMods: [] },
            {
              typeLine: 'Herald of Thunder',
              properties: [{ name: 'Level', values: [['12', 0]] }],
              socketedItems: [],
            },
          ],
          character: { name: 'SpearAmazon', class: 'Huntress', level: 40, league: 'Standard' },
        },
        'account',
        'Player#1234',
      ),
      { hashes: [9, 8] },
    )
    expect(character.slots.find((slot) => slot.slot === 'Flask 1')?.name).toBe('Life Flask')
    expect(character.slots.find((slot) => slot.slot === 'Charm 1')?.name).toBe('Thawing Charm')
    expect(character.skills[0]?.gems[0]?.name).toBe('Herald of Thunder')
    expect(character.passives.count).toBe(2)
    expect(character.className).toBe('Huntress')
  })
})
