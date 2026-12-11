import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { advise, getConfig, importAccount, logout, oauthCharacter, oauthCharacters } from './api.ts'
import { clearSession, loadSaved, saveSession, type Step } from './storage.ts'
import { evaluate } from '../shared/checks.ts'
import { ascendanciesFor, BUDGETS, CLASSES, PLAYSTYLES } from '../shared/classes.ts'
import { parsePobCode } from '../shared/pob.ts'
import { formatStat, sheetOf } from '../shared/stats.ts'
import type { AccountCharacter, AppConfig, BuildGoal, Character, Finding, LlmAdvice } from '../shared/types.ts'

const STEPS: Array<{ id: Step; label: string }> = [
  { id: 'goal', label: 'Goal' },
  { id: 'import', label: 'Import' },
  { id: 'summary', label: 'Gear' },
  { id: 'advice', label: 'Plan' },
]

function fillClass(value: number | undefined, cap: number) {
  if (value == null) return 'fill-0'
  const pct = Math.max(0, Math.min(100, (value / cap) * 100))
  return `fill-${Math.round(pct / 5)}`
}

function Meter({ label, value, cap }: { label: string; value?: number; cap: number }) {
  const short = value != null && value < cap
  return (
    <div>
      <div className="meter-top">
        <span>{label}</span>
        <strong>{value == null ? '—' : `${Math.round(value)}%`}</strong>
      </div>
      <div className="track" aria-hidden="true">
        <div className={`fill ${fillClass(value, cap)} ${short ? 'bad' : ''}`} />
      </div>
    </div>
  )
}

function Findings({ findings }: { findings: Finding[] }) {
  if (findings.length === 0) return <p className="note">No defensive gaps stood out in this import.</p>
  return (
    <div className="stack">
      {findings.map((finding) => (
        <article key={finding.id} className="card">
          <div className="finding-top">
            <h3>{finding.title}</h3>
            <span className={`chip ${finding.severity === 'critical' ? 'crit' : finding.severity === 'warn' ? 'warn' : ''}`}>
              {finding.severity === 'critical' ? 'Fix first' : finding.severity === 'warn' ? 'Next' : 'Note'}
            </span>
          </div>
          <p className="muted">{finding.detail}</p>
        </article>
      ))}
    </div>
  )
}

function PlanView({ advice }: { advice: LlmAdvice }) {
  return (
    <div className="stack">
      <article className="card">
        <h2>Suggested plan</h2>
        <p>{advice.summary}</p>
      </article>
      {advice.priorities.map((item, index) => (
        <article key={`${item.title}-${index}`} className="card priority">
          <div className="num">{index + 1}</div>
          <div>
            <h3>{item.title}</h3>
            {item.why ? <p className="muted">{item.why}</p> : null}
            <p>{item.action}</p>
          </div>
        </article>
      ))}
      {advice.slots.length > 0 ? (
        <article className="card">
          <h2>Slots to upgrade</h2>
          <div className="stack">
            {advice.slots.map((slot) => (
              <div key={slot.slot}>
                <h3>{slot.slot}</h3>
                {slot.weakness ? <p className="muted">{slot.weakness}</p> : null}
                <p>{slot.target}</p>
              </div>
            ))}
          </div>
        </article>
      ) : null}
      {advice.skills.length > 0 ? (
        <article className="card">
          <h2>Skill links</h2>
          {advice.skills.map((skill) => (
            <div key={skill.name}>
              <h3>{skill.name}</h3>
              <div className="gems">
                {skill.supports.map((support) => (
                  <span key={support} className="chip support">{support}</span>
                ))}
              </div>
              {skill.why ? <p className="muted">{skill.why}</p> : null}
            </div>
          ))}
        </article>
      ) : null}
      {advice.defense.length > 0 ? (
        <article className="card">
          <h2>Defence checklist</h2>
          <ul className="mods">
            {advice.defense.map((item) => (
              <li key={item.check}>
                <strong>{item.check}</strong>
                {item.status ? ` — ${item.status}` : ''}
                {item.note ? `. ${item.note}` : ''}
              </li>
            ))}
          </ul>
        </article>
      ) : null}
    </div>
  )
}

export function App() {
  const saved = useMemo(loadSaved, [])
  const [step, setStep] = useState<Step>(saved.step)
  const [goal, setGoal] = useState<BuildGoal>(saved.goal)
  const [character, setCharacter] = useState<Character | null>(saved.character)
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [oauthError, setOauthError] = useState('')
  const [plan, setPlan] = useState<{ status: 'idle' | 'loading' | 'ready' | 'error'; advice?: LlmAdvice; message?: string }>({ status: 'idle' })
  const [planNonce, setPlanNonce] = useState(0)
  const planDone = useRef('')

  useEffect(() => {
    saveSession({ step, goal, character })
  }, [step, goal, character])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [step])

  useEffect(() => {
    void getConfig().then(setConfig)
    const params = new URLSearchParams(window.location.search)
    const error = params.get('oauth_error')
    if (error) {
      setOauthError(error)
      setStep('import')
      window.history.replaceState({}, '', '/')
    } else if (params.get('oauth') === '1') {
      setStep('import')
      window.history.replaceState({}, '', '/')
    }
  }, [])

  const findings = useMemo(() => (character ? evaluate(character, goal) : []), [character, goal])
  const adviceKey = useMemo(() => JSON.stringify({ goal, character }), [goal, character])

  useEffect(() => {
    if (step !== 'advice' || !character || !config?.llm) return
    const key = `${adviceKey}:${planNonce}`
    if (planDone.current === key) return
    const controller = new AbortController()
    setPlan({ status: 'loading' })
    advise(goal, character, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        if (result.llm) {
          planDone.current = key
          setPlan({ status: 'ready', advice: result.llm })
        } else {
          setPlan({ status: 'error', message: result.llmError || 'No plan was returned.' })
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) return
        setPlan({ status: 'error', message: error instanceof Error ? error.message : 'The plan request failed.' })
      })
    return () => controller.abort()
  }, [step, adviceKey, config?.llm, character, goal, planNonce])

  function go(next: Step) {
    if ((next === 'summary' || next === 'advice') && !character) return
    setStep(next)
  }

  function reset() {
    clearSession()
    setCharacter(null)
    setGoal({ text: '', className: '', ascendancy: '', mainSkill: '', playstyle: '', budget: '' })
    setStep('goal')
    setPlan({ status: 'idle' })
  }

  return (
    <div className="app">
      <header className="top">
        <div>
          <p className="eyebrow">Path of Exile 2</p>
          <h1>Build Advisor</h1>
        </div>
        <button type="button" className="ghost" onClick={reset}>Clear</button>
      </header>
      <nav className="steps" aria-label="Steps">
        {STEPS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-current={step === item.id ? 'step' : undefined}
            disabled={(item.id === 'summary' || item.id === 'advice') && !character}
            onClick={() => go(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {step === 'goal' ? <GoalStep goal={goal} onChange={setGoal} onNext={() => setStep('import')} /> : null}
      {step === 'import' ? (
        <ImportStep
          config={config}
          oauthError={oauthError}
          onCharacter={(next) => {
            setCharacter(next)
            setStep('summary')
          }}
        />
      ) : null}
      {step === 'summary' && character ? <SummaryStep character={character} onNext={() => setStep('advice')} /> : null}
      {step === 'advice' && character ? (
        <AdviceStep
          goal={goal}
          findings={findings}
          config={config}
          plan={plan}
          onRetry={() => setPlanNonce((value) => value + 1)}
        />
      ) : null}

      <footer>This product isn't affiliated with or endorsed by Grinding Gear Games in any way.</footer>
    </div>
  )
}

function GoalStep({ goal, onChange, onNext }: { goal: BuildGoal; onChange: (goal: BuildGoal) => void; onNext: () => void }) {
  const ascendancies = goal.className ? ascendanciesFor(goal.className) : CLASSES.flatMap((entry) => entry.ascendancies)
  return (
    <form
      className="card"
      onSubmit={(event) => {
        event.preventDefault()
        onNext()
      }}
    >
      <h2>What do you want to play?</h2>
      <p className="lede">A sentence is enough. The picks below just keep the plan pointed at the same build.</p>
      <label>
        <span>Build goal</span>
        <textarea
          value={goal.text}
          placeholder="Lightning spear Amazon, clear speed, budget gear"
          onChange={(event) => onChange({ ...goal, text: event.target.value })}
        />
      </label>
      <div className="row two">
        <label>
          <span>Class</span>
          <select
            value={goal.className}
            onChange={(event) => {
              const className = event.target.value
              const allowed = ascendanciesFor(className)
              onChange({ ...goal, className, ascendancy: allowed.includes(goal.ascendancy) ? goal.ascendancy : '' })
            }}
          >
            <option value="">Any</option>
            {CLASSES.map((entry) => (
              <option key={entry.name} value={entry.name}>{entry.name}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Ascendancy</span>
          <select value={goal.ascendancy} onChange={(event) => onChange({ ...goal, ascendancy: event.target.value })}>
            <option value="">Any</option>
            {ascendancies.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Main skill</span>
          <input value={goal.mainSkill} placeholder="Lightning Spear" onChange={(event) => onChange({ ...goal, mainSkill: event.target.value })} />
        </label>
        <label>
          <span>Playstyle</span>
          <select value={goal.playstyle} onChange={(event) => onChange({ ...goal, playstyle: event.target.value })}>
            <option value="">Any</option>
            {PLAYSTYLES.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Budget</span>
          <select value={goal.budget} onChange={(event) => onChange({ ...goal, budget: event.target.value })}>
            <option value="">Any</option>
            {BUDGETS.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="actions">
        <button className="primary wide" type="submit">Continue to import</button>
      </div>
    </form>
  )
}

function ImportStep({
  config,
  oauthError,
  onCharacter,
}: {
  config: AppConfig | null
  oauthError: string
  onCharacter: (character: Character) => void
}) {
  const errorRef = useRef<HTMLParagraphElement>(null)
  const [code, setCode] = useState('')
  const [account, setAccount] = useState('')
  const [characterName, setCharacterName] = useState('')
  const [error, setError] = useState(oauthError)
  const [busy, setBusy] = useState(false)
  const [listed, setListed] = useState<AccountCharacter[]>([])
  const [listSource, setListSource] = useState<'account' | 'oauth'>('account')
  const [signedIn, setSignedIn] = useState(config?.signedIn ?? false)
  const [accountLabel, setAccountLabel] = useState(config?.account)

  useEffect(() => {
    setSignedIn(config?.signedIn ?? false)
    setAccountLabel(config?.account)
  }, [config])

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'center' })
  }, [error])

  async function importCode(text: string) {
    setBusy(true)
    setError('')
    try {
      onCharacter(await parsePobCode(text))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not read that code.')
    } finally {
      setBusy(false)
    }
  }

  async function loadSample() {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/sample.pob.txt')
      if (!response.ok) throw new Error('The sample build is missing.')
      const text = await response.text()
      setCode(text)
      onCharacter(await parsePobCode(text))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load the sample.')
    } finally {
      setBusy(false)
    }
  }

  async function lookupAccount(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setListed([])
    try {
      const result = await importAccount(account, characterName || undefined)
      if (result.character) onCharacter(result.character)
      else {
        setListSource('account')
        setListed(result.characters ?? [])
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The account lookup failed.')
    } finally {
      setBusy(false)
    }
  }

  async function loadMine() {
    setBusy(true)
    setError('')
    try {
      const result = await oauthCharacters()
      setListSource('oauth')
      setListed(result.characters)
      if (result.characters.length === 0) setError('This account has no Path of Exile 2 characters.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load characters.')
    } finally {
      setBusy(false)
    }
  }

  async function pick(name: string, source: 'account' | 'oauth') {
    setBusy(true)
    setError('')
    try {
      if (source === 'oauth') {
        const result = await oauthCharacter(name)
        onCharacter(result.character)
      } else {
        const result = await importAccount(account, name)
        if (!result.character) throw new Error('That character did not include gear.')
        onCharacter(result.character)
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not import that character.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      {error ? <p className="alert" role="alert" ref={errorRef}>{error}</p> : null}
      <form
        className="card"
        onSubmit={(event) => {
          event.preventDefault()
          void importCode(code)
        }}
      >
        <h2>Path of Building code</h2>
        <p className="lede">In Path of Building for PoE2, open Import/Export, press Generate, then Copy. The code never needs your account password.</p>
        <label>
          <span>Export code</span>
          <textarea
            value={code}
            spellCheck={false}
            autoCapitalize="off"
            placeholder="Paste the code here"
            onChange={(event) => setCode(event.target.value)}
          />
        </label>
        <div className="actions">
          <button className="primary" type="submit" disabled={busy || code.trim().length === 0}>Import code</button>
          <button className="ghost" type="button" disabled={busy} onClick={() => void loadSample()}>Load a sample build</button>
        </div>
      </form>

      <form className="card" onSubmit={(event) => void lookupAccount(event)}>
        <h2>Account name</h2>
        <p className="lede">
          This asks Path of Exile for a public profile. Private profiles, and anonymous lookups that GGG refuses, come back as a clear error. A Path of Building code is the reliable import.
        </p>
        <label>
          <span>Account</span>
          <input value={account} autoCapitalize="off" autoCorrect="off" placeholder="AccountName#1234" onChange={(event) => setAccount(event.target.value)} />
        </label>
        <label>
          <span>Character</span>
          <input value={characterName} autoCapitalize="off" placeholder="Leave blank to list characters" onChange={(event) => setCharacterName(event.target.value)} />
        </label>
        <div className="actions">
          <button className="primary" type="submit" disabled={busy || account.trim().length < 2}>Look up</button>
          {config?.oauth ? <a className="button ghost" href="/api/oauth/start">Sign in with Path of Exile</a> : null}
          {signedIn ? <button className="ghost" type="button" disabled={busy} onClick={() => void loadMine()}>Load my characters{accountLabel ? ` (${accountLabel})` : ''}</button> : null}
          {signedIn ? (
            <button
              className="ghost"
              type="button"
              onClick={() => {
                void logout().then(() => {
                  setSignedIn(false)
                  setAccountLabel(undefined)
                  setListed([])
                })
              }}
            >
              Sign out
            </button>
          ) : null}
        </div>
        {!config?.oauth ? <p className="muted">Account sign-in stays off until a GGG OAuth client is configured on the server. See the README.</p> : null}
      </form>

      {listed.length > 0 ? (
        <div className="card">
          <h2>Characters</h2>
          <div className="stack">
            {listed.map((entry) => (
              <button
                key={entry.name}
                className="ghost wide"
                type="button"
                disabled={busy}
                onClick={() => void pick(entry.name, listSource)}
              >
                {entry.name}
                {entry.className ? ` · ${entry.className}` : ''}
                {entry.level ? ` · ${entry.level}` : ''}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function SummaryStep({ character, onNext }: { character: Character; onNext: () => void }) {
  const sheet = sheetOf(character)
  const source = character.source === 'pob' ? 'Path of Building code' : character.source === 'oauth' ? 'your Path of Exile account' : 'a public profile lookup'
  return (
    <div className="stack">
      <section className="card">
        <div className="identity">
          <h2>{[character.ascendancy, character.className].filter(Boolean).join(' ') || 'Imported build'}</h2>
          {character.name ? <span className="chip">{character.name}</span> : null}
          {character.level ? <span className="chip">Level {character.level}</span> : null}
          {character.league ? <span className="chip">{character.league}</span> : null}
        </div>
        <p className="muted">Imported from {source}.{sheet.resistsFromGear ? ' Resistances below are added from gear mods only, so the real sheet can be lower.' : ''}</p>
        <div className="meters">
          <Meter label="Fire" value={sheet.fire} cap={75} />
          <Meter label="Cold" value={sheet.cold} cap={75} />
          <Meter label="Lightning" value={sheet.lightning} cap={75} />
          <Meter label="Chaos" value={sheet.chaos} cap={75} />
        </div>
        <div className="stats">
          <div className="stat"><b>{formatStat(sheet.life)}</b><span>Life</span></div>
          <div className="stat"><b>{formatStat(sheet.energyShield)}</b><span>Energy shield</span></div>
          <div className="stat"><b>{formatStat(sheet.armour)}</b><span>Armour</span></div>
          <div className="stat"><b>{formatStat(sheet.evasion)}</b><span>Evasion</span></div>
          <div className="stat"><b>{formatStat(sheet.spirit)}</b><span>Spirit</span></div>
          <div className="stat"><b>{character.passives.count}</b><span>Passive nodes</span></div>
        </div>
        {character.passives.treeUrl ? <p><a href={character.passives.treeUrl}>Open the passive tree</a></p> : null}
        {character.passives.note ? <p className="muted">{character.passives.note}</p> : null}
      </section>

      <section>
        <h2>Gear</h2>
        <div className="stack">
          {character.slots.map((slot) => (
            <article key={slot.slot} className={slot.empty ? 'card slot empty' : 'card slot'}>
              <div className="slot-top">
                <h3>{slot.slot}</h3>
                {slot.rarity ? <span className={`chip rarity-${slot.rarity.toLowerCase()}`}>{slot.rarity}</span> : null}
              </div>
              {slot.empty ? <p className="muted">Empty</p> : (
                <>
                  <p className={slot.rarity ? `rarity-${slot.rarity.toLowerCase()}` : ''}>
                    {slot.name}
                    {slot.base && slot.base !== slot.name ? ` — ${slot.base}` : ''}
                  </p>
                  <ul className="mods">
                    {[...slot.implicits, ...slot.explicits, ...slot.runes].map((mod) => <li key={mod}>{mod}</li>)}
                  </ul>
                </>
              )}
            </article>
          ))}
        </div>
      </section>

      <section>
        <h2>Skills</h2>
        {character.skills.length === 0 ? <p className="note">No skill gems were in this import.</p> : (
          <div className="stack">
            {character.skills.map((group, index) => (
              <article key={`${group.slot ?? 'skill'}-${index}`} className="card">
                <h3>{group.gems.find((gem) => !gem.support)?.name || 'Skill group'}</h3>
                {group.slot ? <p className="muted">{group.slot}</p> : null}
                <div className="gems">
                  {group.gems.map((gem) => (
                    <span key={`${gem.name}-${gem.level ?? 0}`} className={gem.support ? 'chip support' : 'chip'}>
                      {gem.name}
                      {gem.level ? ` ${gem.level}` : ''}
                      {gem.support ? ' · support' : ''}
                    </span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <button className="primary wide" type="button" onClick={onNext}>See the plan</button>
    </div>
  )
}

function AdviceStep({
  goal,
  findings,
  config,
  plan,
  onRetry,
}: {
  goal: BuildGoal
  findings: Finding[]
  config: AppConfig | null
  plan: { status: 'idle' | 'loading' | 'ready' | 'error'; advice?: LlmAdvice; message?: string }
  onRetry: () => void
}) {
  const goalLine = [goal.text, goal.mainSkill, goal.playstyle, goal.budget].filter(Boolean).join(' · ')
  return (
    <div className="stack">
      {goalLine ? <p className="note">Goal: {goalLine}</p> : null}
      <section>
        <h2>What to fix</h2>
        <Findings findings={findings} />
      </section>
      <section>
        <h2>Written plan</h2>
        {!config?.llm ? (
          <p className="note">These checks run without an API key. A written plan that names uniques and support gems needs LLM_API_KEY on the server. The key stays there and is never sent to the browser.</p>
        ) : null}
        {config?.llm && plan.status === 'loading' ? <p className="note">Writing a plan from this character and your goal…</p> : null}
        {config?.llm && plan.status === 'error' ? (
          <div className="alert" role="alert">
            <p>{plan.message}</p>
            <button className="ghost" type="button" onClick={onRetry}>Try again</button>
          </div>
        ) : null}
        {plan.advice ? <PlanView advice={plan.advice} /> : null}
        {plan.advice ? <p className="muted">Patch data can be stale. Check the trade site before you buy a named unique.</p> : null}
      </section>
    </div>
  )
}
