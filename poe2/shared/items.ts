import type { GearSlot } from './types.ts'

const HEADER =
  /^(rarity|energy shield|armour|evasion(?: rating)?|ward|quality|sockets|rune|item level|implicits|requires|level|str|dex|int|radius|limited to|talisman tier|spirit):/i

export function cleanMod(line: string): string {
  return line.replace(/^\{[^}]+\}\s*/, '').trim()
}

export function parseItemText(text: string): Omit<GearSlot, 'slot' | 'empty'> {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  const rarityRaw = lines[0]?.replace(/^Rarity:\s*/i, '') || 'Normal'
  const rarity = rarityRaw.toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase())
  let index = lines[0]?.toLowerCase().startsWith('rarity:') ? 1 : 0
  let name = ''
  let base = ''
  if (/^(Rare|Unique|Relic)$/i.test(rarity)) {
    name = lines[index++] || ''
    base = lines[index++] || name
  } else {
    base = lines[index++] || ''
    name = base
  }

  let quality: number | undefined
  let itemLevel: number | undefined
  let implicitCount = 0
  let sawImplicits = false
  const body: string[] = []
  let corrupted = false

  for (; index < lines.length; index++) {
    const line = lines[index] ?? ''
    if (/^corrupted$/i.test(line)) {
      corrupted = true
      continue
    }
    if (/^(variant|selected variant|has alt variant|selected alt variant)\b/i.test(line)) continue
    const qualityMatch = line.match(/^Quality:\s*\+?(\d+)/i)
    if (qualityMatch) {
      quality = Number(qualityMatch[1])
      continue
    }
    const ilvlMatch = line.match(/^Item Level:\s*(\d+)/i)
    if (ilvlMatch) {
      itemLevel = Number(ilvlMatch[1])
      continue
    }
    const implicitMatch = line.match(/^Implicits:\s*(\d+)/i)
    if (implicitMatch) {
      implicitCount = Number(implicitMatch[1])
      sawImplicits = true
      continue
    }
    if (!sawImplicits && HEADER.test(line)) continue
    body.push(line)
  }

  const implicits = body.slice(0, implicitCount).map(cleanMod).filter(Boolean)
  const rest = body.slice(implicitCount)
  const runes = rest.filter((line) => /^\{rune\}/i.test(line) || /^rune:/i.test(line)).map(cleanMod).filter(Boolean)
  const explicits = rest
    .filter((line) => !/^\{rune\}/i.test(line) && !/^rune:/i.test(line))
    .map(cleanMod)
    .filter(Boolean)

  return {
    name: name || base || 'Unknown item',
    base: base || undefined,
    rarity,
    itemLevel,
    quality,
    implicits,
    explicits,
    runes,
    corrupted: corrupted || undefined,
  }
}

export interface DefenceSums {
  fire: number
  cold: number
  lightning: number
  chaos: number
  life: number
  energyShield: number
}

export function emptyDefence(): DefenceSums {
  return { fire: 0, cold: 0, lightning: 0, chaos: 0, life: 0, energyShield: 0 }
}

function addElement(sums: DefenceSums, element: string, amount: number) {
  const key = element.toLowerCase()
  if (key === 'fire') sums.fire += amount
  else if (key === 'cold') sums.cold += amount
  else if (key === 'lightning') sums.lightning += amount
  else if (key === 'chaos') sums.chaos += amount
}

/** Gear-only totals. These miss the tree, auras, and penalties. */
export function sumGearDefence(slots: GearSlot[]): DefenceSums {
  const sums = emptyDefence()
  for (const slot of slots) {
    if (slot.empty) continue
    for (const line of [...slot.implicits, ...slot.explicits, ...slot.runes]) {
      const all = line.match(/([+-]?\d+)%\s+to\s+all\s+Elemental\s+Resistances/i)
      if (all) {
        const amount = Number(all[1])
        sums.fire += amount
        sums.cold += amount
        sums.lightning += amount
      }
      const pair = line.match(/([+-]?\d+)%\s+to\s+(Fire|Cold|Lightning)\s+and\s+(Fire|Cold|Lightning)\s+Resistances/i)
      if (pair) {
        const amount = Number(pair[1])
        addElement(sums, pair[2] ?? '', amount)
        addElement(sums, pair[3] ?? '', amount)
      }
      const single = line.match(/([+-]?\d+)%\s+to\s+(Fire|Cold|Lightning|Chaos)\s+Resistance/i)
      if (single && !/all elemental/i.test(line) && !/\sand\s/i.test(line)) {
        addElement(sums, single[2] ?? '', Number(single[1]))
      }
      const life = line.match(/\+([0-9]+)\s+to\s+maximum\s+Life/i)
      if (life) sums.life += Number(life[1])
      const energyShield = line.match(/\+([0-9]+)\s+to\s+maximum\s+Energy\s+Shield/i)
      if (energyShield) sums.energyShield += Number(energyShield[1])
    }
  }
  return sums
}
