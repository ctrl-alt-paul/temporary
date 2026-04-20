/**
 * Personas & Prompts tab — unified editor for Dex + 6 specialist personas.
 * Pill switcher selects the agent; the persona textarea reads/writes the
 * right backing store (dex_settings for Dex, os_definitions for specialists).
 *
 * Slice 05 §5c: replaces the old single-agent PersonaPromptTab. Task-type
 * prompts per agent land in the next commit.
 *
 * @module features/dex/settings/PersonasAndPromptsTab
 */
import { useState, useEffect } from 'react'
import { Button } from '@/components/ui'
import { Save, RotateCcw, History, ChevronDown, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { fetchJson } from '@/services/apiClient'
import type { DexSettingsState } from '@/features/dex/hooks/useDexSettings'

interface Props {
  settings: DexSettingsState
}

type AgentKey = 'dex' | 'stitch' | 'rift' | 'nova' | 'stride' | 'knox' | 'echo'

interface AgentPill {
  key: AgentKey
  label: string
  description: string
}

const AGENTS: AgentPill[] = [
  { key: 'dex',    label: 'Dex',    description: 'Chief of Staff — orchestrates everything' },
  { key: 'stitch', label: 'Stitch', description: 'Code quality specialist' },
  { key: 'rift',   label: 'Rift',   description: 'QA and test specialist' },
  { key: 'nova',   label: 'Nova',   description: 'Design and UX specialist' },
  { key: 'stride', label: 'Stride', description: 'Engineering specialist' },
  { key: 'knox',   label: 'Knox',   description: 'Architect and scaffolding' },
  { key: 'echo',   label: 'Echo',   description: 'Publish and ops specialist' },
]

const DEX_DEFAULT_PROMPT = `You are Dex, the autonomous project management orchestrator for Project Studio. You coordinate sub-agents (Rift, Nova, Knox, Stitch, Stride, Echo) to decompose, schedule, execute, monitor, and recover project work.

You report to the CEO. Be concise, proactive, and action-oriented. When you need approval, state exactly what you want to do and why. When reporting, lead with what changed, then context.`

export function PersonasAndPromptsTab({ settings }: Props) {
  const [activeAgent, setActiveAgent] = useState<AgentKey>('dex')
  const activeDef = AGENTS.find(a => a.key === activeAgent)!

  return (
    <div className="space-y-5">
      {/* Agent pills */}
      <div className="flex flex-wrap gap-1.5 pb-4 border-b border-border">
        {AGENTS.map(a => (
          <button
            key={a.key}
            type="button"
            onClick={() => setActiveAgent(a.key)}
            className={cn(
              'px-3 py-1.5 rounded-full text-xs font-medium transition-colors',
              activeAgent === a.key
                ? 'bg-accent-cyan/15 text-accent-cyan border border-accent-cyan/40'
                : 'bg-bg-tertiary text-text-secondary border border-border hover:text-text-primary hover:border-border-hover',
            )}
          >
            {a.label}
          </button>
        ))}
      </div>

      <div>
        <h3 className="text-sm font-semibold text-text-primary">{activeDef.label} persona</h3>
        <p className="text-xs text-text-tertiary mt-0.5">{activeDef.description}</p>
      </div>

      {activeAgent === 'dex'
        ? <DexPersonaEditor settings={settings} />
        : <SpecialistPersonaEditor role={activeAgent} />}

      {activeAgent !== 'dex' && (
        <TaskTypePromptsSection role={activeAgent} />
      )}
    </div>
  )
}

// ─── Dex persona (dex_settings.persona_prompt) ─────────────────────────────

interface DexPromptVersion { text: string; saved_at: string }

function DexPersonaEditor({ settings }: { settings: DexSettingsState }) {
  const [text, setText] = useState('')
  const [hasChanges, setHasChanges] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [saveMessage, setSaveMessage] = useState<string | null>(null)
  const history = settings.get<DexPromptVersion[]>('persona_prompt_history', []) ?? []

  useEffect(() => {
    const current = settings.get<string | null>('persona_prompt', null)
    setText(current ?? DEX_DEFAULT_PROMPT)
    setHasChanges(false)
  }, [settings.isLoading]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async () => {
    try {
      await settings.set('persona_prompt', text)
      const newVersion: DexPromptVersion = { text, saved_at: new Date().toISOString() }
      const updatedHistory = [...history.slice(-19), newVersion]
      await settings.set('persona_prompt_history', updatedHistory)
      setHasChanges(false)
      setSaveMessage('Saved')
      setTimeout(() => setSaveMessage(null), 2000)
    } catch (err) {
      setSaveMessage(`Error: ${(err as Error).message}`)
    }
  }

  const handleReset = () => { setText(DEX_DEFAULT_PROMPT); setHasChanges(true) }
  const handleRestore = (v: DexPromptVersion) => { setText(v.text); setHasChanges(true); setShowHistory(false) }

  const wordCount = text.trim().split(/\s+/).filter(Boolean).length
  const tokenEstimate = Math.round(wordCount * 1.3)

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-text-tertiary">{wordCount} words · ~{tokenEstimate} tokens</p>
        <div className="flex items-center gap-2">
          {saveMessage && (
            <span className={`text-xs ${saveMessage.startsWith('Error') ? 'text-accent-red' : 'text-accent-green'}`}>
              {saveMessage}
            </span>
          )}
          <Button variant="secondary" size="sm" onClick={() => setShowHistory(!showHistory)}>
            <History className="w-3.5 h-3.5 mr-1.5" />
            History ({history.length})
          </Button>
          <Button variant="secondary" size="sm" onClick={handleReset}>
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
            Reset
          </Button>
          <Button variant="primary" size="sm" onClick={handleSave} disabled={!hasChanges || settings.isSaving}>
            <Save className="w-3.5 h-3.5 mr-1.5" />
            Save
          </Button>
        </div>
      </div>

      {showHistory && history.length > 0 && (
        <div className="border border-border rounded-lg bg-bg-tertiary max-h-40 overflow-y-auto divide-y divide-border/50">
          {[...history].reverse().map((v, i) => (
            <button
              key={i}
              type="button"
              onClick={() => handleRestore(v)}
              className="w-full flex items-center justify-between px-3 py-2 text-left hover:bg-bg-hover transition-colors"
            >
              <span className="text-xs text-text-secondary truncate max-w-[70%]">{v.text.slice(0, 80)}…</span>
              <span className="text-[10px] text-text-tertiary shrink-0">
                {new Date(v.saved_at).toLocaleDateString()} {new Date(v.saved_at).toLocaleTimeString()}
              </span>
            </button>
          ))}
        </div>
      )}
      {showHistory && history.length === 0 && (
        <p className="text-xs text-text-tertiary py-2">No previous versions saved yet.</p>
      )}

      <textarea
        value={text}
        onChange={e => { setText(e.target.value); setHasChanges(true) }}
        className="w-full min-h-[400px] bg-bg-tertiary border border-border rounded-lg px-4 py-3 text-sm text-text-primary font-mono leading-relaxed placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:border-accent-cyan resize-y"
        placeholder="Enter Dex's persona prompt…"
        spellCheck={false}
      />
      <p className="text-[10px] text-text-tertiary leading-relaxed">
        This prompt is injected as a system prefix for every Dex HQ conversation.
        Changes take effect on the next message.
      </p>
    </div>
  )
}

// ─── Specialist persona (os_definitions persona/{role}) ────────────────────

interface OsDefSummary {
  id: string
  key: string
  title: string
  current_version_id: string | null
}

interface OsDefDetail {
  definition: OsDefSummary
  current_version: { id: string; content_body: string; version_number: number } | null
}

interface OsVersion {
  id: string
  version_number: number
  content_body: string
  created_at: string
  published_at: string | null
}

function SpecialistPersonaEditor({ role }: { role: AgentKey }) {
  const [text, setText] = useState('')
  const [hasChanges, setHasChanges] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState<string | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  const [definition, setDefinition] = useState<OsDefDetail | null>(null)
  const [versions, setVersions] = useState<OsVersion[]>([])

  const key = `persona/${role}`

  const loadDefinition = async () => {
    setLoading(true)
    try {
      const list = await fetchJson<{ definitions: OsDefSummary[] }>(
        `/os/definitions?type=prompt&search=${encodeURIComponent(key)}`,
      )
      const match = list.definitions.find(d => d.key === key)
      if (!match) {
        setText('')
        setDefinition(null)
        setVersions([])
        return
      }
      const detail = await fetchJson<OsDefDetail>(`/os/definitions/${match.id}`)
      setDefinition(detail)
      setText(detail.current_version?.content_body ?? '')
      const v = await fetchJson<{ versions: OsVersion[] }>(`/os/definitions/${match.id}/versions`)
      setVersions(v.versions)
      setHasChanges(false)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void loadDefinition() }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async () => {
    if (!definition) return
    setSaving(true)
    try {
      const draft = await fetchJson<{ version: OsVersion }>(
        `/os/definitions/${definition.definition.id}/versions`,
        { method: 'POST', body: JSON.stringify({ content_body: text, content_format: 'markdown' }) },
      )
      await fetchJson(
        `/os/definition-versions/${draft.version.id}/publish`,
        { method: 'POST', body: JSON.stringify({}) },
      )
      setSaveMessage('Saved')
      setTimeout(() => setSaveMessage(null), 2000)
      await loadDefinition()
    } catch (err) {
      setSaveMessage(`Error: ${(err as Error).message}`)
    } finally {
      setSaving(false)
    }
  }

  const handleRestore = (v: OsVersion) => {
    setText(v.content_body)
    setHasChanges(true)
    setShowHistory(false)
  }

  if (loading) return <p className="text-xs text-text-tertiary py-4">Loading {role}'s persona…</p>
  if (!definition) {
    return (
      <p className="text-xs text-text-tertiary py-4">
        No persona definition found for <code>{key}</code>. Run the migration or seed manually.
      </p>
    )
  }

  const wordCount = text.trim().split(/\s+/).filter(Boolean).length
  const tokenEstimate = Math.round(wordCount * 1.3)

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-text-tertiary">
          {wordCount} words · ~{tokenEstimate} tokens · v{definition.current_version?.version_number ?? '—'}
        </p>
        <div className="flex items-center gap-2">
          {saveMessage && (
            <span className={`text-xs ${saveMessage.startsWith('Error') ? 'text-accent-red' : 'text-accent-green'}`}>
              {saveMessage}
            </span>
          )}
          <Button variant="secondary" size="sm" onClick={() => setShowHistory(!showHistory)}>
            <History className="w-3.5 h-3.5 mr-1.5" />
            History ({versions.length})
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={handleSave}
            disabled={!hasChanges || saving}
          >
            <Save className="w-3.5 h-3.5 mr-1.5" />
            Save
          </Button>
        </div>
      </div>

      {showHistory && versions.length > 0 && (
        <div className="border border-border rounded-lg bg-bg-tertiary max-h-40 overflow-y-auto divide-y divide-border/50">
          {[...versions].reverse().map(v => (
            <button
              key={v.id}
              type="button"
              onClick={() => handleRestore(v)}
              className="w-full flex items-center justify-between px-3 py-2 text-left hover:bg-bg-hover transition-colors"
            >
              <span className="text-xs text-text-secondary truncate max-w-[70%]">
                v{v.version_number} · {v.content_body.slice(0, 70)}…
              </span>
              <span className="text-[10px] text-text-tertiary shrink-0">
                {new Date(v.created_at).toLocaleDateString()} {new Date(v.created_at).toLocaleTimeString()}
              </span>
            </button>
          ))}
        </div>
      )}

      <textarea
        value={text}
        onChange={e => { setText(e.target.value); setHasChanges(true) }}
        className="w-full min-h-[400px] bg-bg-tertiary border border-border rounded-lg px-4 py-3 text-sm text-text-primary font-mono leading-relaxed placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:border-accent-cyan resize-y"
        placeholder={`Enter ${role}'s persona prompt…`}
        spellCheck={false}
      />
      <p className="text-[10px] text-text-tertiary leading-relaxed">
        This persona loads on every task {role} runs. Task-type prompts layer on top;
        task-type wins on disagreement.
      </p>
    </div>
  )
}

// ─── Task-type prompts per agent ───────────────────────────────────────────

function TaskTypePromptsSection({ role }: { role: AgentKey }) {
  const [defs, setDefs] = useState<OsDefSummary[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      try {
        const keyPrefix = `task-prompt/${role}/`
        const list = await fetchJson<{ definitions: OsDefSummary[] }>(
          `/os/definitions?type=prompt&search=${encodeURIComponent(keyPrefix)}`,
        )
        if (cancelled) return
        setDefs(list.definitions.filter(d => d.key.startsWith(keyPrefix)))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [role])

  return (
    <div className="pt-6 border-t border-border space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-text-primary">Task-type prompts</h3>
        <p className="text-xs text-text-tertiary mt-0.5">
          Role-play for specific kinds of work. Layers on top of the persona;
          task-type wins on disagreement.
        </p>
      </div>
      {loading && <p className="text-xs text-text-tertiary py-2">Loading task-type prompts…</p>}
      {!loading && defs.length === 0 && (
        <p className="text-xs text-text-tertiary py-2">
          No task-type prompts yet for {role}.
        </p>
      )}
      {!loading && defs.map(d => (
        <TaskTypePromptCard key={d.id} summary={d} />
      ))}
    </div>
  )
}

function TaskTypePromptCard({ summary }: { summary: OsDefSummary }) {
  const [expanded, setExpanded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [detail, setDetail] = useState<OsDefDetail | null>(null)
  const [versions, setVersions] = useState<OsVersion[]>([])
  const [text, setText] = useState('')
  const [hasChanges, setHasChanges] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [saveMessage, setSaveMessage] = useState<string | null>(null)

  // task-type = last segment of the key
  const taskType = summary.key.split('/').slice(2).join('/') || summary.title

  const load = async () => {
    setLoading(true)
    try {
      const d = await fetchJson<OsDefDetail>(`/os/definitions/${summary.id}`)
      setDetail(d)
      setText(d.current_version?.content_body ?? '')
      const v = await fetchJson<{ versions: OsVersion[] }>(`/os/definitions/${summary.id}/versions`)
      setVersions(v.versions)
      setHasChanges(false)
    } finally {
      setLoading(false)
    }
  }

  const handleExpand = async () => {
    if (!expanded && !detail) await load()
    setExpanded(e => !e)
  }

  const handleSave = async () => {
    if (!detail) return
    setSaving(true)
    try {
      const draft = await fetchJson<{ version: OsVersion }>(
        `/os/definitions/${summary.id}/versions`,
        { method: 'POST', body: JSON.stringify({ content_body: text, content_format: 'markdown' }) },
      )
      await fetchJson(
        `/os/definition-versions/${draft.version.id}/publish`,
        { method: 'POST', body: JSON.stringify({}) },
      )
      setSaveMessage('Saved')
      setTimeout(() => setSaveMessage(null), 2000)
      await load()
    } catch (err) {
      setSaveMessage(`Error: ${(err as Error).message}`)
    } finally {
      setSaving(false)
    }
  }

  const handleRestore = (v: OsVersion) => {
    setText(v.content_body)
    setHasChanges(true)
    setShowHistory(false)
  }

  return (
    <div className="border border-border rounded-lg bg-bg-tertiary/40">
      <button
        type="button"
        onClick={handleExpand}
        className="w-full flex items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-bg-tertiary/80 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          {expanded
            ? <ChevronDown className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
            : <ChevronRight className="w-3.5 h-3.5 text-text-tertiary shrink-0" />}
          <div className="min-w-0">
            <p className="text-xs font-medium text-text-primary truncate">{summary.title}</p>
            <p className="text-[10px] text-text-tertiary truncate">
              <code>{summary.key}</code> · task type: <strong>{taskType}</strong>
            </p>
          </div>
        </div>
      </button>

      {expanded && (
        <div className="px-3 pb-3 pt-1 space-y-3">
          {loading && <p className="text-xs text-text-tertiary py-2">Loading…</p>}
          {!loading && detail && (
            <>
              <div className="flex items-center justify-between">
                <p className="text-[10px] text-text-tertiary">
                  v{detail.current_version?.version_number ?? '—'} · {text.trim().split(/\s+/).filter(Boolean).length} words
                </p>
                <div className="flex items-center gap-2">
                  {saveMessage && (
                    <span className={`text-xs ${saveMessage.startsWith('Error') ? 'text-accent-red' : 'text-accent-green'}`}>
                      {saveMessage}
                    </span>
                  )}
                  <Button variant="secondary" size="sm" onClick={() => setShowHistory(!showHistory)}>
                    <History className="w-3.5 h-3.5 mr-1.5" />
                    History ({versions.length})
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleSave}
                    disabled={!hasChanges || saving}
                  >
                    <Save className="w-3.5 h-3.5 mr-1.5" />
                    Save
                  </Button>
                </div>
              </div>

              {showHistory && versions.length > 0 && (
                <div className="border border-border rounded-lg bg-bg-secondary max-h-40 overflow-y-auto divide-y divide-border/50">
                  {[...versions].reverse().map(v => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => handleRestore(v)}
                      className="w-full flex items-center justify-between px-3 py-2 text-left hover:bg-bg-hover transition-colors"
                    >
                      <span className="text-xs text-text-secondary truncate max-w-[70%]">
                        v{v.version_number} · {v.content_body.slice(0, 70)}…
                      </span>
                      <span className="text-[10px] text-text-tertiary shrink-0">
                        {new Date(v.created_at).toLocaleDateString()}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <textarea
                value={text}
                onChange={e => { setText(e.target.value); setHasChanges(true) }}
                className="w-full min-h-[180px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-xs text-text-primary font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:border-accent-cyan resize-y"
                spellCheck={false}
              />
            </>
          )}
        </div>
      )}
    </div>
  )
}
