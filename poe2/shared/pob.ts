import { resolveClass } from './classes.ts'
import { parseItemText } from './items.ts'
import type { Character, Gem, GearSlot, SkillGroup } from './types.ts'
import { childrenNamed, documentElement, firstChild, parseXml, type XmlNode } from './xml.ts'

const CORE_SLOTS = ['Weapon 1', 'Helmet', 'Body Armour', 'Gloves', 'Boots', 'Amulet', 'Ring 1', 'Ring 2', 'Belt']

const SLOT_ORDER = [
  'Weapon 1',
  'Weapon 2',
  'Weapon 1 Swap',
  'Weapon 2 Swap',
  'Helmet',
  'Body Armour',
  'Gloves',
  'Boots',
  'Amulet',
  'Ring 1',
  'Ring 2',
  'Ring 3',
  'Belt',
  'Flask 1',
  'Flask 2',
  'Charm 1',
  'Charm 2',
  'Charm 3',
]

export class ImportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ImportError'
  }
}

function padBase64(value: string): string {
  return value + '='.repeat((4 - (value.length % 4)) % 4)
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(padBase64(value))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

async function inflate(bytes: Uint8Array, format: CompressionFormat): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream(format))
  return new Response(stream).text()
}

/** Path of Building codes are URL-safe base64 around a zlib wrapper. Gzip and raw deflate are accepted too. */
export async function decodePob(input: string): Promise<string> {
  const trimmed = input.trim()
  if (!trimmed) throw new ImportError('Paste a Path of Building code first.')
  if (/^https?:/i.test(trimmed)) {
    throw new ImportError('Paste the export code, not a share link. In Path of Building use Import/Export, then Generate, then Copy.')
  }
  if (trimmed.startsWith('<')) return trimmed

  let compact = trimmed.replace(/\s+/g, '')
  if ((compact.startsWith('"') && compact.endsWith('"')) || (compact.startsWith("'") && compact.endsWith("'"))) {
    compact = compact.slice(1, -1)
  }
  if (compact.length < 16) throw new ImportError('That code is too short to be a Path of Building export.')

  let bytes: Uint8Array
  try {
    bytes = decodeBase64(compact.replace(/-/g, '+').replace(/_/g, '/'))
  } catch {
    throw new ImportError("That doesn't look like a Path of Building code.")
  }
  if (bytes.length < 8) throw new ImportError("That doesn't look like a Path of Building code.")

  const formats: CompressionFormat[] = ['deflate', 'gzip', 'deflate-raw']
  for (const format of formats) {
    try {
      const xml = await inflate(bytes, format)
      if (xml.includes('PathOfBuilding')) return xml
    } catch {
      // Try the next wrapper. PoB itself writes a zlib header.
    }
  }
  throw new ImportError("That code didn't decompress into a Path of Building build. Generate a fresh code from the PoE2 version of Path of Building.")
}

function numberAttr(value: string | undefined): number | undefined {
  if (value == null || value === '') return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

function isSupportGem(attrs: Record<string, string>): boolean {
  if (attrs.support === 'true') return true
  const skillId = attrs.skillId || ''
  const gemId = attrs.gemId || ''
  return /^Support/i.test(skillId) || /SupportGem|\/Support/i.test(gemId)
}

function gemFrom(node: XmlNode): Gem | null {
  const name = node.attrs.nameSpec || node.attrs.skillId || node.attrs.gemId
  if (!name) return null
  return {
    name,
    level: numberAttr(node.attrs.level),
    quality: numberAttr(node.attrs.quality),
    support: isSupportGem(node.attrs),
    enabled: node.attrs.enabled !== 'false',
  }
}

function skillGroups(skills: XmlNode | undefined): SkillGroup[] {
  if (!skills) return []
  const sets = childrenNamed(skills, 'SkillSet')
  const active = skills.attrs.activeSkillSet
  let set = sets.find((entry) => entry.attrs.id === active)
  if (!set && active) {
    const index = Number(active) - 1
    if (Number.isFinite(index) && sets[index]) set = sets[index]
  }
  const container = set ?? (sets.length === 0 ? skills : sets[0])
  if (!container) return []
  return childrenNamed(container, 'Skill').map((skill) => ({
    slot: skill.attrs.slot || undefined,
    enabled: skill.attrs.enabled !== 'false',
    gems: childrenNamed(skill, 'Gem').map(gemFrom).filter((gem): gem is Gem => gem != null),
  }))
}

function slottedItems(items: XmlNode | undefined): GearSlot[] {
  if (!items) return []
  const sets = childrenNamed(items, 'ItemSet')
  const active = items.attrs.activeItemSet
  let set = sets.find((entry) => entry.attrs.id === active)
  if (!set && active) {
    const index = Number(active) - 1
    if (Number.isFinite(index) && sets[index]) set = sets[index]
  }
  set = set ?? sets[0]
  const byId = new Map<string, ReturnType<typeof parseItemText>>()
  for (const item of childrenNamed(items, 'Item')) {
    if (!item.attrs.id) continue
    byId.set(item.attrs.id, parseItemText(item.text))
  }
  const filled = new Map<string, GearSlot>()
  for (const slot of set ? childrenNamed(set, 'Slot') : []) {
    const name = slot.attrs.name
    const itemId = slot.attrs.itemId || slot.attrs.itemPb || ''
    if (!name) continue
    if (itemId === '0' || itemId === '' || !byId.has(itemId)) {
      filled.set(name, { slot: name, empty: true, implicits: [], explicits: [], runes: [] })
      continue
    }
    filled.set(name, { slot: name, empty: false, ...byId.get(itemId)! })
  }
  for (const name of CORE_SLOTS) {
    if (!filled.has(name)) filled.set(name, { slot: name, empty: true, implicits: [], explicits: [], runes: [] })
  }
  return [...filled.values()].sort((a, b) => rank(a.slot) - rank(b.slot))
}

function rank(slot: string): number {
  const index = SLOT_ORDER.indexOf(slot)
  return index === -1 ? SLOT_ORDER.length + 1 : index
}

function playerStats(build: XmlNode | undefined): Record<string, number> {
  const stats: Record<string, number> = {}
  if (!build) return stats
  for (const stat of childrenNamed(build, 'PlayerStat')) {
    const name = stat.attrs.stat
    const value = numberAttr(stat.attrs.value)
    if (name && value != null) stats[name] = value
  }
  return stats
}

function passivesOf(tree: XmlNode | undefined): Character['passives'] {
  if (!tree) return { count: 0, hashes: [] }
  const specs = childrenNamed(tree, 'Spec')
  const active = tree.attrs.activeSpec
  let spec = specs.find((entry) => entry.attrs.id === active)
  if (!spec && active) {
    const index = Number(active) - 1
    if (Number.isFinite(index) && specs[index]) spec = specs[index]
  }
  spec = spec ?? specs[0]
  const hashes = (spec?.attrs.nodes ?? '')
    .split(/[,\s]+/)
    .map((part) => Number(part))
    .filter((part) => Number.isFinite(part) && part > 0)
  const url = spec ? firstChild(spec, 'URL')?.text.trim() : undefined
  return {
    count: hashes.length,
    hashes,
    treeUrl: url || undefined,
  }
}

export function parsePobXml(xml: string): Character {
  const doc = documentElement(parseXml(xml))
  if (!doc) throw new ImportError('That file is XML, but it is not a Path of Building build.')
  const build = firstChild(doc, 'Build')
  const className = build?.attrs.className
  const ascendancy = build?.attrs.ascendClassName
  const resolved = !className && ascendancy ? resolveClass(ascendancy) : { className, ascendancy }
  return {
    source: 'pob',
    className: resolved.className || undefined,
    ascendancy: ascendancy || resolved.ascendancy,
    level: numberAttr(build?.attrs.level),
    stats: playerStats(build),
    slots: slottedItems(firstChild(doc, 'Items')),
    skills: skillGroups(firstChild(doc, 'Skills')),
    passives: passivesOf(firstChild(doc, 'Tree')),
  }
}

export async function parsePobCode(code: string): Promise<Character> {
  return parsePobXml(await decodePob(code))
}

export { CORE_SLOTS, SLOT_ORDER }
