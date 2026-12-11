/** Playable roster at Path of Exile 2 1.0 (11 December 2026). Free text still covers anything missing. */
export interface ClassOption {
  name: string
  ascendancies: string[]
}

export const CLASSES: ClassOption[] = [
  { name: 'Warrior', ascendancies: ['Titan', 'Warbringer', 'Smith of Kitava'] },
  { name: 'Mercenary', ascendancies: ['Tactician', 'Witchhunter', 'Gemling Legionnaire'] },
  { name: 'Ranger', ascendancies: ['Deadeye', 'Pathfinder'] },
  { name: 'Huntress', ascendancies: ['Amazon', 'Ritualist', 'Spirit Walker'] },
  { name: 'Monk', ascendancies: ['Invoker', 'Acolyte of Chayula', 'Martial Artist'] },
  { name: 'Sorceress', ascendancies: ['Stormweaver', 'Chronomancer', 'Disciple of Varashta'] },
  { name: 'Witch', ascendancies: ['Infernalist', 'Blood Mage', 'Lich'] },
  { name: 'Druid', ascendancies: ['Oracle', 'Shaman'] },
  { name: 'Shadow', ascendancies: ['Assassin', 'Infiltrator'] },
  { name: 'Duelist', ascendancies: ['Knight', 'Master at Arms'] },
]

export const PLAYSTYLES = ['Clear speed', 'Bossing', 'Balanced', 'League start', 'Endgame']
export const BUDGETS = ['Budget', 'Mid', 'High', 'No limit']

export function ascendanciesFor(className: string): string[] {
  return CLASSES.find((entry) => entry.name === className)?.ascendancies ?? []
}

/** GGG's character payload often reports the ascendancy in `class` once the character has ascended. */
export function resolveClass(raw: string | undefined): { className?: string; ascendancy?: string } {
  if (!raw) return {}
  const name = raw.trim()
  for (const entry of CLASSES) {
    if (entry.name.toLowerCase() === name.toLowerCase()) return { className: entry.name }
    const ascendancy = entry.ascendancies.find((item) => item.toLowerCase() === name.toLowerCase())
    if (ascendancy) return { className: entry.name, ascendancy }
  }
  return { className: name }
}
