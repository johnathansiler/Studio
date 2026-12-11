export type CharacterSource = 'pob' | 'account' | 'oauth'

export interface BuildGoal {
  text: string
  className: string
  ascendancy: string
  mainSkill: string
  playstyle: string
  budget: string
}

export interface GearSlot {
  slot: string
  empty: boolean
  name?: string
  base?: string
  rarity?: string
  itemLevel?: number
  quality?: number
  implicits: string[]
  explicits: string[]
  runes: string[]
  corrupted?: boolean
}

export interface Gem {
  name: string
  level?: number
  quality?: number
  support: boolean
  enabled: boolean
}

export interface SkillGroup {
  slot?: string
  enabled: boolean
  gems: Gem[]
}

export interface PassiveSummary {
  count: number
  hashes: number[]
  specialisations?: { set1: number; set2: number; set3: number }
  treeUrl?: string
  note?: string
}

export interface Character {
  source: CharacterSource
  name?: string
  account?: string
  className?: string
  ascendancy?: string
  level?: number
  league?: string
  stats: Record<string, number>
  slots: GearSlot[]
  skills: SkillGroup[]
  passives: PassiveSummary
}

export type FindingSeverity = 'critical' | 'warn' | 'info'

export interface Finding {
  id: string
  severity: FindingSeverity
  title: string
  detail: string
  slot?: string
}

export interface LlmPriority {
  title: string
  why: string
  action: string
}

export interface LlmSlot {
  slot: string
  weakness: string
  target: string
}

export interface LlmSkill {
  name: string
  supports: string[]
  why: string
}

export interface LlmDefense {
  check: string
  status: string
  note: string
}

export interface LlmAdvice {
  summary: string
  priorities: LlmPriority[]
  slots: LlmSlot[]
  skills: LlmSkill[]
  defense: LlmDefense[]
}

export interface AdviceResponse {
  llmConfigured: boolean
  deterministic: Finding[]
  llm: LlmAdvice | null
  llmError?: string
}

export interface AccountCharacter {
  name: string
  className?: string
  level?: number
  league?: string
}

export interface AppConfig {
  llm: boolean
  oauth: boolean
  signedIn: boolean
  account?: string
}

export const emptyGoal = (): BuildGoal => ({
  text: '',
  className: '',
  ascendancy: '',
  mainSkill: '',
  playstyle: '',
  budget: '',
})
