import type { BuildGoal, Character, Finding, FindingSeverity, SkillGroup } from './types.ts'
import { sheetOf } from './stats.ts'

const RESIST_CAP = 75

const SLOT_HINTS: Record<string, string> = {
  'Weapon 1': 'a weapon with high damage rolls and enough sockets for the main skill',
  Helmet: 'life or energy shield, and two resistances',
  'Body Armour': 'a high defence base with life and resistances',
  Gloves: 'life, one resistance, and attack or cast speed',
  Boots: 'life, one resistance, and movement speed',
  Amulet: 'spirit or attributes, life, and a damage stat',
  'Ring 1': 'life and two resistances',
  'Ring 2': 'life and two resistances',
  Belt: 'life and resistances',
  'Flask 1': 'a life flask with faster recovery',
}

function finding(id: string, severity: FindingSeverity, title: string, detail: string, slot?: string): Finding {
  return { id, severity, title, detail, slot }
}

function activeGem(group: SkillGroup) {
  const enabled = group.gems.filter((gem) => gem.enabled)
  return enabled.find((gem) => !gem.support) ?? enabled[0]
}

function skillLabel(name: string): string {
  return name.replace(/([a-z])([A-Z])/g, '$1 $2')
}

export function evaluate(character: Character, goal?: BuildGoal): Finding[] {
  const sheet = sheetOf(character)
  const findings: Finding[] = []
  const gearNote = sheet.resistsFromGear
    ? ' These numbers are added from gear mods only, so the real sheet can be lower once the tree and penalties are included.'
    : ''
  const lifeNote = sheet.lifeFromGear
    ? ' This life total is added from gear mods only, so it misses the tree.'
    : ''
  const openSlots = character.slots.filter((slot) => slot.empty && SLOT_HINTS[slot.slot] && slot.slot !== 'Flask 1').map((slot) => slot.slot)
  const openNote = openSlots.length ? ` Open slots: ${openSlots.join(', ')}.` : ''

  const resists: Array<['fire' | 'cold' | 'lightning', string]> = [
    ['fire', 'Fire'],
    ['cold', 'Cold'],
    ['lightning', 'Lightning'],
  ]
  for (const [key, label] of resists) {
    const value = sheet[key]
    if (value == null) {
      findings.push(
        finding(
          `resist-${key}-missing`,
          'info',
          `${label} resistance was not in the import`,
          `The cap is ${RESIST_CAP}%. Import a Path of Building code if you want the calculated sheet, not just the items.`,
        ),
      )
      continue
    }
    if (value < 60) {
      findings.push(
        finding(
          `resist-${key}`,
          'critical',
          `${label} resistance is uncapped (${Math.round(value)}%)`,
          `You need ${Math.round(RESIST_CAP - value)}% more ${label.toLowerCase()} resistance to reach ${RESIST_CAP}%.${openNote}${gearNote}`,
        ),
      )
    } else if (value < RESIST_CAP) {
      findings.push(
        finding(
          `resist-${key}`,
          'warn',
          `${label} resistance is short of the cap (${Math.round(value)}%)`,
          `${Math.round(RESIST_CAP - value)}% more ${label.toLowerCase()} resistance reaches ${RESIST_CAP}%.${openNote}${gearNote}`,
        ),
      )
    }
  }

  if (sheet.chaos == null) {
    findings.push(finding('resist-chaos-missing', 'info', 'Chaos resistance was not in the import', 'Negative chaos resistance makes chaos hits hurt more than the tooltip suggests.'))
  } else if (sheet.chaos < 0) {
    findings.push(
      finding(
        'resist-chaos',
        'critical',
        `Chaos resistance is negative (${Math.round(sheet.chaos)}%)`,
        `Chaos damage is being amplified. A chaos resistance roll on a ring or the belt is the usual fix. The cap is ${RESIST_CAP}%.${gearNote}`,
      ),
    )
  } else if (sheet.chaos < 40) {
    findings.push(
      finding(
        'resist-chaos',
        'warn',
        `Chaos resistance is low (${Math.round(sheet.chaos)}%)`,
        `You are not taking extra chaos damage, but you are far from the ${RESIST_CAP}% cap.${gearNote}`,
      ),
    )
  }

  for (const slot of character.slots) {
    if (!slot.empty) continue
    const hint = SLOT_HINTS[slot.slot]
    if (!hint || slot.slot === 'Flask 1') continue
    const core = ['Weapon 1', 'Helmet', 'Body Armour', 'Gloves', 'Boots', 'Amulet', 'Ring 1', 'Ring 2', 'Belt'].includes(slot.slot)
    if (!core) continue
    findings.push(
      finding(
        `empty-${slot.slot.toLowerCase().replace(/\s+/g, '-')}`,
        'critical',
        `${slot.slot} is empty`,
        `Look for ${hint}. An empty slot is a hole in both damage and defence.`,
        slot.slot,
      ),
    )
  }

  const flask = character.slots.find((slot) => slot.slot === 'Flask 1')
  if (!flask || flask.empty) {
    findings.push(finding('empty-flask', 'warn', 'No life flask is equipped', 'Equip a life flask before spending currency on rare gear. Recovery rate is the useful roll.', 'Flask 1'))
  }

  const level = character.level ?? 1
  const life = sheet.life
  const energyShield = sheet.energyShield ?? 0
  const energyShieldBuild = energyShield > (life ?? 0) * 1.5 && energyShield >= 800
  if (level >= 50 && !energyShieldBuild && life != null && life < 1500) {
    findings.push(
      finding(
        'pool-life',
        'critical',
        `Life is very low (${Math.round(life)})`,
        `At level ${level} this pool will fall over to normal hits. Life on the body armour, helmet, and amulet is the first craft.${lifeNote}`,
      ),
    )
  } else if (level >= 70 && !energyShieldBuild && life != null && life < 3500) {
    findings.push(
      finding(
        'pool-life',
        'warn',
        `Life pool is ${Math.round(life)}`,
        `At level ${level} a life build is steadier around 3500 or more, unless energy shield is carrying you. This import shows ${Math.round(energyShield)} energy shield.${lifeNote}`,
      ),
    )
  } else if (level >= 70 && energyShieldBuild && energyShield < 4000) {
    findings.push(
      finding(
        'pool-es',
        'warn',
        `Energy shield is ${Math.round(energyShield)}`,
        'An energy shield build wants a larger pool on the body armour and helmet before more damage.',
      ),
    )
  }

  if (level >= 60 && (sheet.armour ?? 0) < 1000 && (sheet.evasion ?? 0) < 1000 && energyShield < 1500 && (sheet.armour != null || sheet.evasion != null)) {
    findings.push(
      finding(
        'mitigation',
        'warn',
        'Armour and evasion are both thin',
        `Armour is ${Math.round(sheet.armour ?? 0)} and evasion is ${Math.round(sheet.evasion ?? 0)}. One real defensive layer on the body armour matters more than another damage roll.`,
      ),
    )
  }

  for (const group of character.skills) {
    if (!group.enabled) continue
    const main = activeGem(group)
    if (!main || main.support) continue
    const supports = group.gems.filter((gem) => gem.enabled && gem.support)
    if (supports.length === 0) {
      findings.push(
        finding(
          `supports-${main.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          'warn',
          `${skillLabel(main.name)} has no support gems`,
          'The skill is socketed alone. Supports are how a skill scales in Path of Exile 2. Fill its sockets before buying a better weapon.',
          group.slot,
        ),
      )
    }
    if (level >= 65 && (main.level ?? 1) < 12) {
      findings.push(
        finding(
          `gem-level-${main.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          'warn',
          `${skillLabel(main.name)} is only level ${main.level ?? 1}`,
          `At character level ${level} the main skill should be much higher. Gem levels are a larger damage gain than most early gear.`,
          group.slot,
        ),
      )
    }
  }

  const wanted = goal?.mainSkill.trim()
  if (wanted) {
    const present = character.skills.some((group) => group.gems.some((gem) => !gem.support && gem.name.toLowerCase().includes(wanted.toLowerCase())))
    if (!present) {
      findings.push(
        finding(
          'goal-skill',
          'info',
          `${wanted} is not socketed`,
          'The goal names a skill this character is not using. The plan below can still aim at it, but the current links are for the gems that are actually equipped.',
        ),
      )
    }
  }

  const rank: Record<FindingSeverity, number> = { critical: 0, warn: 1, info: 2 }
  return findings.sort((a, b) => rank[a.severity] - rank[b.severity] || a.title.localeCompare(b.title))
}
