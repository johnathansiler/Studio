import { emptyGoal, type BuildGoal, type Character } from '../shared/types.ts'

const KEY = 'poe2-advisor-v1'

export type Step = 'goal' | 'import' | 'summary' | 'advice'

export interface SavedSession {
  step: Step
  goal: BuildGoal
  character: Character | null
}

export function loadSaved(): SavedSession {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { step: 'goal', goal: emptyGoal(), character: null }
    const parsed = JSON.parse(raw) as Partial<SavedSession>
    const step = parsed.step === 'import' || parsed.step === 'summary' || parsed.step === 'advice' ? parsed.step : 'goal'
    return {
      step: parsed.character ? step : step === 'summary' || step === 'advice' ? 'import' : step,
      goal: { ...emptyGoal(), ...(parsed.goal ?? {}) },
      character: parsed.character ?? null,
    }
  } catch {
    return { step: 'goal', goal: emptyGoal(), character: null }
  }
}

export function saveSession(session: SavedSession) {
  try {
    localStorage.setItem(KEY, JSON.stringify(session))
  } catch {
    // Private mode and a full disk both leave the session in memory for this visit.
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // Ignore storage failures. The in-memory reset still happens.
  }
}
