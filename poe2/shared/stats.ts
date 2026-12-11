import { sumGearDefence } from './items.ts'
import type { Character } from './types.ts'

const ALIASES = {
  life: ['Life', 'TotalLife', 'LifeUnreserved'],
  energyShield: ['EnergyShield', 'TotalEnergyShield'],
  mana: ['Mana', 'ManaUnreserved'],
  spirit: ['Spirit', 'SpiritUnreserved'],
  armour: ['Armour', 'TotalArmour'],
  evasion: ['Evasion', 'TotalEvasion'],
  fire: ['FireResist', 'FireResistance', 'TotalFireResist'],
  cold: ['ColdResist', 'ColdResistance', 'TotalColdResist'],
  lightning: ['LightningResist', 'LightningResistance', 'TotalLightningResist'],
  chaos: ['ChaosResist', 'ChaosResistance', 'TotalChaosResist'],
} as const

export interface Sheet {
  life?: number
  energyShield?: number
  mana?: number
  spirit?: number
  armour?: number
  evasion?: number
  fire?: number
  cold?: number
  lightning?: number
  chaos?: number
  /** Resistances were added from item mods because the import had no calculated sheet. */
  resistsFromGear: boolean
  /** Life was added from item mods because the import had no calculated life. */
  lifeFromGear: boolean
}

function pick(stats: Record<string, number>, keys: readonly string[]): number | undefined {
  for (const key of keys) {
    const value = stats[key]
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  return undefined
}

export function sheetOf(character: Character): Sheet {
  const stats = character.stats
  const life = pick(stats, ALIASES.life)
  const energyShield = pick(stats, ALIASES.energyShield)
  const fire = pick(stats, ALIASES.fire)
  const cold = pick(stats, ALIASES.cold)
  const lightning = pick(stats, ALIASES.lightning)
  const chaos = pick(stats, ALIASES.chaos)
  const hasSheetResists = [fire, cold, lightning, chaos].some((value) => value != null)
  const gear = sumGearDefence(character.slots)
  return {
    life: life ?? (gear.life > 0 ? gear.life : undefined),
    energyShield: energyShield ?? (gear.energyShield > 0 ? gear.energyShield : undefined),
    mana: pick(stats, ALIASES.mana),
    spirit: pick(stats, ALIASES.spirit),
    armour: pick(stats, ALIASES.armour),
    evasion: pick(stats, ALIASES.evasion),
    fire: hasSheetResists ? fire : gear.fire,
    cold: hasSheetResists ? cold : gear.cold,
    lightning: hasSheetResists ? lightning : gear.lightning,
    chaos: hasSheetResists ? chaos : gear.chaos,
    resistsFromGear: !hasSheetResists,
    lifeFromGear: life == null,
  }
}

export function formatStat(value: number | undefined, suffix = ''): string {
  if (value == null || !Number.isFinite(value)) return '—'
  const rounded = Math.round(value)
  return `${rounded}${suffix}`
}
