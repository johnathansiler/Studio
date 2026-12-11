import { resolveClass } from './classes.ts'
import { cleanMod } from './items.ts'
import type { AccountCharacter, Character, Gem, GearSlot, SkillGroup } from './types.ts'

/** inventoryId values Path of Building maps for a PoE2 character import. */
const SLOT_MAP: Record<string, string> = {
  Weapon: 'Weapon 1',
  Offhand: 'Weapon 2',
  Weapon2: 'Weapon 1 Swap',
  Offhand2: 'Weapon 2 Swap',
  Helm: 'Helmet',
  BodyArmour: 'Body Armour',
  Gloves: 'Gloves',
  Boots: 'Boots',
  Amulet: 'Amulet',
  Ring: 'Ring 1',
  Ring2: 'Ring 2',
  Ring3: 'Ring 3',
  Belt: 'Belt',
}

const FRAME = ['Normal', 'Magic', 'Rare', 'Unique']

interface GggMod {
  description?: string
}

interface GggProperty {
  name?: string
  values?: Array<[string, number] | string>
}

interface GggItem {
  inventoryId?: string
  name?: string
  typeLine?: string
  baseType?: string
  rarity?: string
  frameType?: number
  ilvl?: number
  x?: number
  explicitMods?: Array<string | GggMod>
  implicitMods?: Array<string | GggMod>
  enchantMods?: Array<string | GggMod>
  runeMods?: Array<string | GggMod>
  properties?: GggProperty[]
  socketedItems?: GggItem[]
  support?: boolean
  corrupted?: boolean
  identified?: boolean
}

interface GggCharacter {
  name?: string
  class?: string
  level?: number
  league?: string
  equipment?: GggItem[]
  skills?: GggItem[]
  jewels?: GggItem[]
  passives?: {
    hashes?: number[]
    specialisations?: Record<string, number[]>
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
}

function modLines(mods: Array<string | GggMod> | undefined): string[] {
  if (!mods) return []
  return mods
    .map((mod) => (typeof mod === 'string' ? mod : mod.description || ''))
    .map(cleanMod)
    .filter(Boolean)
}

function propertyNumber(item: GggItem, name: string): number | undefined {
  const property = item.properties?.find((entry) => entry.name?.toLowerCase() === name.toLowerCase())
  const raw = property?.values?.[0]
  const text = Array.isArray(raw) ? raw[0] : raw
  if (typeof text !== 'string') return undefined
  const match = text.match(/-?\d+/)
  return match ? Number(match[0]) : undefined
}

function rarityOf(item: GggItem): string | undefined {
  if (item.rarity) return item.rarity
  if (item.frameType != null && FRAME[item.frameType]) return FRAME[item.frameType]
  return undefined
}

function flaskSlot(item: GggItem): string | undefined {
  const x = item.x ?? 0
  if (x > 1) return `Charm ${x - 1}`
  return `Flask ${x + 1}`
}

export function slotNameFor(item: GggItem, jewelIndex: number): string | undefined {
  if (item.inventoryId === 'Flask') return flaskSlot(item)
  if (item.inventoryId === 'PassiveJewels') return `Jewel ${jewelIndex}`
  if (item.inventoryId && SLOT_MAP[item.inventoryId]) return SLOT_MAP[item.inventoryId]
  if (item.inventoryId) return item.inventoryId
  return undefined
}

function gearFromItem(item: GggItem, slot: string): GearSlot {
  const named = Boolean(item.name && item.name.trim())
  return {
    slot,
    empty: false,
    name: named ? item.name : item.typeLine || item.baseType || 'Unknown item',
    base: item.baseType || item.typeLine || undefined,
    rarity: rarityOf(item),
    itemLevel: item.ilvl,
    quality: propertyNumber(item, 'Quality'),
    implicits: [...modLines(item.enchantMods), ...modLines(item.implicitMods)],
    explicits: item.identified === false ? ['Unidentified'] : modLines(item.explicitMods),
    runes: modLines(item.runeMods),
    corrupted: item.corrupted || undefined,
  }
}

function gemFromItem(item: GggItem, support: boolean): Gem {
  return {
    name: item.typeLine || item.baseType || item.name || 'Unknown gem',
    level: propertyNumber(item, 'Level'),
    quality: propertyNumber(item, 'Quality'),
    support,
    enabled: true,
  }
}

function skillsFrom(items: GggItem[] | undefined): SkillGroup[] {
  if (!items) return []
  return items
    .filter((item) => !item.support)
    .map((item) => {
      const supports = (item.socketedItems ?? []).map((socketed) => gemFromItem(socketed, socketed.support !== false))
      return {
        slot: item.inventoryId,
        enabled: true,
        gems: [gemFromItem(item, false), ...supports],
      }
    })
}

function hashesOf(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  return value.map((entry) => Number(entry)).filter((entry) => Number.isFinite(entry))
}

function passivesFrom(value: unknown): Character['passives'] {
  const record = asRecord(value)
  const hashes = hashesOf(record?.hashes ?? value)
  const specs = asRecord(record?.specialisations)
  const countOf = (key: string) => (Array.isArray(specs?.[key]) ? (specs[key] as unknown[]).length : 0)
  const specialisations = specs
    ? { set1: countOf('set1'), set2: countOf('set2'), set3: countOf('set3') }
    : undefined
  return {
    count: hashes.length,
    hashes: hashes.slice(0, 400),
    specialisations,
  }
}

function withEmptyCores(slots: GearSlot[]): GearSlot[] {
  const present = new Set(slots.map((slot) => slot.slot))
  const next = [...slots]
  for (const name of ['Weapon 1', 'Helmet', 'Body Armour', 'Gloves', 'Boots', 'Amulet', 'Ring 1', 'Ring 2', 'Belt']) {
    if (!present.has(name)) next.push({ slot: name, empty: true, implicits: [], explicits: [], runes: [] })
  }
  return next
}

export function characterListFromGgg(body: unknown): AccountCharacter[] {
  const record = asRecord(body)
  const list = Array.isArray(body) ? body : Array.isArray(record?.characters) ? record.characters : []
  return list.flatMap((entry) => {
    const item = asRecord(entry)
    if (!item || typeof item.name !== 'string' || !item.name) return []
    const identity = resolveClass(typeof item.class === 'string' ? item.class : undefined)
    return [
      {
        name: item.name,
        className: identity.ascendancy || identity.className,
        level: typeof item.level === 'number' ? item.level : undefined,
        league: typeof item.league === 'string' ? item.league : undefined,
      },
    ]
  })
}

function characterObject(body: unknown): GggCharacter | null {
  const record = asRecord(body)
  if (!record) return null
  const wrapped = asRecord(record.character)
  if (wrapped && (wrapped.equipment || wrapped.skills || wrapped.passives || wrapped.name)) return wrapped as GggCharacter
  if (record.equipment || record.skills || record.passives) return record as GggCharacter
  return null
}

export function characterFromGgg(body: unknown, source: Character['source'], account?: string): Character {
  const direct = characterObject(body)
  const record = asRecord(body)
  const items = Array.isArray(record?.items) ? (record.items as GggItem[]) : direct?.equipment
  const skills = direct?.skills ?? (Array.isArray(record?.skills) ? (record.skills as GggItem[]) : undefined)
  const meta = asRecord(record?.character)
  const name = direct?.name || (typeof meta?.name === 'string' ? meta.name : undefined)
  const classRaw = direct?.class || (typeof meta?.class === 'string' ? meta.class : undefined)
  const identity = resolveClass(classRaw)
  const level = direct?.level ?? (typeof meta?.level === 'number' ? meta.level : undefined)
  const league = direct?.league || (typeof meta?.league === 'string' ? meta.league : undefined)
  let jewelIndex = 1
  const slots: GearSlot[] = []
  const looseSkills: GggItem[] = []
  for (const item of items ?? []) {
    if (item.support) continue
    const slot = slotNameFor(item, jewelIndex)
    if (!slot) {
      const looksLikeGem = Boolean(item.socketedItems?.length) || item.properties?.some((property) => property.name === 'Level')
      if (looksLikeGem) looseSkills.push(item)
      continue
    }
    if (slot.startsWith('Jewel')) jewelIndex += 1
    slots.push(gearFromItem(item, slot))
  }
  const passiveSource = direct?.passives ?? record?.passives
  return {
    source,
    name,
    account,
    className: identity.className,
    ascendancy: identity.ascendancy,
    level,
    league,
    stats: {},
    slots: withEmptyCores(slots),
    skills: skillsFrom(skills ?? (looseSkills.length ? looseSkills : undefined)),
    passives: passivesFrom(passiveSource),
  }
}

export function mergePassives(character: Character, passivesBody: unknown, note?: string): Character {
  const record = asRecord(passivesBody)
  const nested = record?.passives ?? record
  const passives = passivesFrom(nested)
  if (note) passives.note = note
  else if (passives.count === 0 && passivesBody == null) passives.note = 'Passive tree could not be loaded.'
  return { ...character, passives }
}
