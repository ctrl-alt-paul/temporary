/**
 * DexGuidePanel — slide-over panel with categorised prompt examples.
 * Shows what to say, what Dex does, where results appear, and what mode
 * is needed. Copy button inserts prompt into chat. Search to filter.
 * CEO-quality visual design — dark, spacious, scannable.
 * @module features/dex/components/DexGuidePanel
 */
import { useState, useMemo } from 'react'
import {
  X, Search, Copy, Check, Rocket, Brain, Calendar, Shield,
  BarChart3, Zap, Eye, MessageSquare,
} from 'lucide-react'
import { cn } from '@/lib/utils'

// ─── Guide data ──────────────────────────────────────────────────────────────

interface GuideExample {
  prompt: string
  what: string[]
  where: { icon: string; label: string }[]
  mode: string
  tip?: string
}

interface GuideCategory {
  id: string
  title: string
  icon: typeof Rocket
  color: string
  description: string
  examples: GuideExample[]
}

const CATEGORIES: GuideCategory[] = [
  {
    id: 'getting-started',
    title: 'Getting Started',
    icon: MessageSquare,
    color: 'text-accent-cyan',
    description: 'Ask Dex about your projects — status, tasks, progress',
    examples: [
      {
        prompt: "How's project X doing?",
        what: [
          'Reads the project snapshot (tasks, pipeline, cost, gate status)',
          'Summarises everything in a few lines',
        ],
        where: [
          { icon: '💬', label: 'Chat response' },
        ],
        mode: 'Any mode',
      },
      {
        prompt: 'What happened overnight?',
        what: [
          'Checks heartbeat and recent activity across all projects',
          'Reports completions, failures, pending approvals',
        ],
        where: [
          { icon: '💬', label: 'Chat response' },
        ],
        mode: 'Any mode',
      },
      {
        prompt: 'What do we know about this project?',
        what: [
          'Reads project snapshot plus all stored notes and memory',
          'Synthesises a comprehensive status overview',
        ],
        where: [
          { icon: '💬', label: 'Chat response' },
        ],
        mode: 'Any mode',
      },
    ],
  },
  {
    id: 'running-work',
    title: 'Running Work',
    icon: Rocket,
    color: 'text-accent-green',
    description: 'Tell Dex to execute tasks, pipelines, and complete projects',
    examples: [
      {
        prompt: 'Generate tasks from the brief',
        what: [
          'Dispatches Rift (planning agent) to read the brief',
          'Creates task rows with titles, descriptions, and stage assignments',
        ],
        where: [
          { icon: '📋', label: 'Project Detail — tasks appear' },
          { icon: '📊', label: 'Pulse strip — running count' },
          { icon: '⚡', label: 'Activity tab — task creation events' },
        ],
        mode: 'Any mode',
      },
      {
        prompt: 'Start the pipeline',
        what: [
          'Begins executing tasks in order using sub-agents (Knox, Nova, etc.)',
          'Each task runs with the appropriate engine and model from the tier ladder',
        ],
        where: [
          { icon: '📊', label: 'Pulse strip — running count increases' },
          { icon: '📋', label: 'Project Detail — task statuses update live' },
          { icon: '⚡', label: 'Activity tab — execution events' },
          { icon: '🔔', label: 'Notifications — on completion or failure' },
        ],
        mode: 'Any mode',
      },
      {
        prompt: 'Complete this project',
        what: [
          'Checks if tasks exist — generates them from brief if not',
          'Starts the pipeline to run all tasks',
          'When a stage finishes, advances the gate to the next stage',
          'Continues until all stages are done',
        ],
        where: [
          { icon: '📊', label: 'Pulse strip — running count' },
          { icon: '📋', label: 'Project Detail — task statuses' },
          { icon: '✅', label: 'Approvals tab — gate advance requests (supervised)' },
          { icon: '🔔', label: 'Notifications — completions, failures' },
          { icon: '📱', label: 'Telegram — failures and gate requests' },
        ],
        mode: 'Supervised or Autonomous',
        tip: 'In supervised mode, Dex will ask your approval before advancing each gate. In autonomous mode, gates advance automatically.',
      },
      {
        prompt: 'Run the next task',
        what: [
          'Finds the next queued task in the current stage',
          'Dispatches the appropriate sub-agent to execute it',
        ],
        where: [
          { icon: '📊', label: 'Pulse strip — running count' },
          { icon: '📋', label: 'Project Detail — task status changes' },
        ],
        mode: 'Any mode',
      },
      {
        prompt: 'Retry that failed task with better guidance',
        what: [
          'Re-runs the last failed task with additional instructions appended',
          'Sub-agent gets the new guidance plus original prompt',
        ],
        where: [
          { icon: '📊', label: 'Pulse strip — running count' },
          { icon: '📋', label: 'Project Detail — task retries' },
          { icon: '⚡', label: 'Activity tab — retry event' },
        ],
        mode: 'Any mode',
      },
    ],
  },
  {
    id: 'scheduling',
    title: 'Scheduling',
    icon: Calendar,
    color: 'text-accent-amber',
    description: 'Schedule work for later or set up recurring jobs',
    examples: [
      {
        prompt: 'Schedule a scan for 5pm today',
        what: [
          'Creates a one-time scheduled job for 5pm (your timezone)',
          'Job appears on the calendar and runs automatically at that time',
        ],
        where: [
          { icon: '📅', label: 'Calendar — job block at 5pm' },
          { icon: '🔔', label: 'Notification when it completes' },
        ],
        mode: 'Any mode',
      },
      {
        prompt: 'Run a briefing every morning at 7am',
        what: [
          'Creates a recurring job with a cron schedule',
          'Runs daily and sends results to Telegram + dashboard',
        ],
        where: [
          { icon: '📅', label: 'Calendar — recurring blocks' },
          { icon: '📱', label: 'Telegram — daily briefing message' },
          { icon: '🔔', label: 'Dashboard notification' },
        ],
        mode: 'Any mode',
      },
      {
        prompt: 'Work on this for 2 hours then stop',
        what: [
          'Creates a time-budget monitor (2 hour limit)',
          'Starts the pipeline immediately',
          'After 2 hours, Dex gracefully stops all work on this project',
        ],
        where: [
          { icon: '📊', label: 'Pulse strip — running, then stops' },
          { icon: '📋', label: 'Project Detail — tasks progress then pause' },
          { icon: '🔔', label: 'Notification when time budget expires' },
        ],
        mode: 'Supervised or Autonomous',
      },
      {
        prompt: 'Run this tonight while I sleep',
        what: [
          'Schedules the pipeline to start at a late hour',
          'Work runs overnight, results ready in the morning',
        ],
        where: [
          { icon: '📅', label: 'Calendar — overnight job block' },
          { icon: '📱', label: 'Telegram — morning summary' },
        ],
        mode: 'Any mode',
        tip: 'Combine with "stop at 80% credits" to prevent overnight overspend.',
      },
    ],
  },
  {
    id: 'research',
    title: 'Research & Discovery',
    icon: BarChart3,
    color: 'text-accent-purple',
    description: 'Run market research, competitor analysis, and feature scans',
    examples: [
      {
        prompt: 'Do market research on competitors',
        what: [
          'Dispatches Echo (discovery agent) to run a competitive scan',
          'Analyses competitors and generates proposals with evidence',
        ],
        where: [
          { icon: '⚡', label: 'Activity tab — scan execution' },
          { icon: '📥', label: 'Proposals page — results with evidence' },
          { icon: '🔔', label: 'Notification when scan completes' },
        ],
        mode: 'Any mode',
      },
      {
        prompt: 'Find features similar products have',
        what: [
          'Runs a feature scan across similar products',
          'Generates feature proposals ranked by signal strength',
        ],
        where: [
          { icon: '📥', label: 'Proposals page — feature ideas with evidence' },
          { icon: '⚡', label: 'Activity tab — scan events' },
        ],
        mode: 'Any mode',
      },
      {
        prompt: 'Review the proposals and tell me what looks good',
        what: [
          'Reads all pending proposals',
          'Analyses each one and surfaces the top recommendations with rationale',
        ],
        where: [
          { icon: '💬', label: 'Chat — ranked recommendations' },
        ],
        mode: 'Any mode',
        tip: 'Dex won\'t approve proposals without your explicit confirmation — even in autonomous mode.',
      },
    ],
  },
  {
    id: 'monitoring',
    title: 'Monitoring & Safety',
    icon: Shield,
    color: 'text-accent-red',
    description: 'Set guardrails, watch conditions, and chain actions',
    examples: [
      {
        prompt: 'Stop when credits hit 80%',
        what: [
          'Creates a credits threshold monitor',
          'When any provider reaches 80% usage, Dex gracefully stops',
        ],
        where: [
          { icon: '📊', label: 'Pulse strip — shows stopped state' },
          { icon: '🔔', label: 'Notification + Telegram alert' },
          { icon: '💰', label: 'Credits page — budget banner' },
        ],
        mode: 'Any mode',
      },
      {
        prompt: 'When project X finishes, start project Y',
        what: [
          'Creates a project completion monitor on X',
          'When X is done, automatically starts Y\'s pipeline',
        ],
        where: [
          { icon: '📊', label: 'Pulse strip — running count transitions' },
          { icon: '⚡', label: 'Activity tab — chain events' },
        ],
        mode: 'Supervised or Autonomous',
      },
      {
        prompt: 'If a task fails, switch to Claude Code CLI',
        what: [
          'Creates a task failure monitor',
          'On failure, changes the project\'s build engine to Claude Code',
          'Next retry uses the more capable engine',
        ],
        where: [
          { icon: '⚡', label: 'Activity tab — engine switch event' },
          { icon: '📋', label: 'Project settings — engine updated' },
        ],
        mode: 'Supervised or Autonomous',
      },
      {
        prompt: 'Pause Dex for an hour',
        what: [
          'Dex sleeps — no new autonomous actions for 1 hour',
          'Running work continues but nothing new starts',
          'Auto-wakes after the duration',
        ],
        where: [
          { icon: '📊', label: 'Pulse strip — shows "sleeping"' },
        ],
        mode: 'Any mode',
        tip: 'Sleep ≠ STOP. Sleep prevents new actions. STOP kills running work too.',
      },
      {
        prompt: 'STOP everything',
        what: [
          'Immediately kills all running jobs and sub-agents',
          'Pauses Dex everywhere — nothing runs until you resume',
        ],
        where: [
          { icon: '📊', label: 'Pulse strip — red STOPPED state' },
          { icon: '🔔', label: 'Notification — emergency stop' },
          { icon: '📱', label: 'Telegram — stop confirmation' },
        ],
        mode: 'Any mode',
        tip: 'Use the red STOP button in the pulse strip for fastest access.',
      },
    ],
  },
  {
    id: 'memory',
    title: 'Memory & Notes',
    icon: Brain,
    color: 'text-accent-cyan',
    description: 'Help Dex remember decisions, context, and preferences',
    examples: [
      {
        prompt: 'Remember that we decided to use REST not GraphQL',
        what: [
          'Appends a note to the project\'s memory',
          'Dex includes this in context for all future conversations about this project',
        ],
        where: [
          { icon: '🧠', label: 'Project memory — persisted' },
        ],
        mode: 'Any mode',
      },
      {
        prompt: 'The client wants dark mode as a priority',
        what: [
          'Stores this as a project note',
          'Influences future task generation and prioritisation',
        ],
        where: [
          { icon: '🧠', label: 'Project memory — persisted' },
        ],
        mode: 'Any mode',
      },
      {
        prompt: 'Always use Opus for this project',
        what: [
          'Dex notes the preference',
          'You can also set this in Project Settings → Dex → or Stage Settings',
        ],
        where: [
          { icon: '🧠', label: 'Project memory' },
          { icon: '⚙️', label: 'Can also set in project settings' },
        ],
        mode: 'Any mode',
      },
    ],
  },
  {
    id: 'modes',
    title: 'Understanding Modes',
    icon: Eye,
    color: 'text-text-secondary',
    description: 'How the four autonomy modes affect what Dex can do',
    examples: [
      {
        prompt: 'Set this project to supervised',
        what: [
          'Changes the project\'s autonomy mode to supervised',
          'Dex can now act autonomously for allowed tools',
          'Dangerous actions (delete, gate advance, publish) queue approvals for you',
        ],
        where: [
          { icon: '🏷️', label: 'Left rail — mode badge changes' },
          { icon: '📋', label: 'Project Detail — mode badge' },
          { icon: '✅', label: 'Approvals tab — requests appear here' },
        ],
        mode: 'Any mode (changes the target project)',
      },
      {
        prompt: 'Set this project to autonomous',
        what: [
          'Full freedom — Dex acts without asking, within budget gates',
          'Only stops on budget breach or hard failure',
          'Everything is logged and revertible',
        ],
        where: [
          { icon: '⚡', label: 'Activity tab — all actions logged' },
          { icon: '↩️', label: 'History tab — revert any action' },
        ],
        mode: 'Any mode',
        tip: 'Start with supervised to build trust. Move to autonomous once you\'re comfortable with Dex\'s decisions.',
      },
      {
        prompt: 'Pause only this project',
        what: [
          'Sets the project back to manual mode',
          'Other projects continue at their current mode',
          'Resume by setting back to supervised or autonomous',
        ],
        where: [
          { icon: '🏷️', label: 'Left rail — mode changes to manual' },
        ],
        mode: 'Any mode',
      },
    ],
  },
]

// ─── Component ───────────────────────────────────────────────────────────────

interface Props {
  open: boolean
  onClose: () => void
  onInsertPrompt: (prompt: string) => void
}

export function DexGuidePanel({ open, onClose, onInsertPrompt }: Props) {
  const [search, setSearch] = useState('')
  const [expandedCategory, setExpandedCategory] = useState<string | null>('getting-started')
  const [copiedPrompt, setCopiedPrompt] = useState<string | null>(null)

  const filtered = useMemo(() => {
    if (!search.trim()) return CATEGORIES
    const q = search.toLowerCase()
    return CATEGORIES.map(cat => ({
      ...cat,
      examples: cat.examples.filter(ex =>
        ex.prompt.toLowerCase().includes(q) ||
        ex.what.some(w => w.toLowerCase().includes(q)) ||
        ex.where.some(w => w.label.toLowerCase().includes(q))
      ),
    })).filter(cat => cat.examples.length > 0)
  }, [search])

  const handleCopy = (prompt: string) => {
    onInsertPrompt(prompt)
    setCopiedPrompt(prompt)
    setTimeout(() => setCopiedPrompt(null), 2000)
  }

  if (!open) return null

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm" onClick={onClose} />

      {/* Panel */}
      <div className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-lg bg-bg-primary border-l border-border shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-right duration-200">
        {/* Header */}
        <div className="shrink-0 px-5 py-4 border-b border-border bg-bg-secondary">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-accent-cyan/10 flex items-center justify-center">
                <Zap className="w-4.5 h-4.5 text-accent-cyan" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-text-primary">Dex Guide</h2>
                <p className="text-[10px] text-text-tertiary">What you can say and what happens</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Search */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-tertiary" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search examples..."
              className="w-full min-h-[36px] pl-9 pr-3 rounded-lg bg-bg-tertiary border border-border text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent-cyan/30 focus:border-accent-cyan"
            />
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {filtered.map(category => {
            const isOpen = expandedCategory === category.id || !!search.trim()
            const Icon = category.icon

            return (
              <div key={category.id} className="border-b border-border/50">
                {/* Category header */}
                <button
                  type="button"
                  onClick={() => setExpandedCategory(isOpen && !search.trim() ? null : category.id)}
                  className="w-full flex items-center gap-3 px-5 py-3.5 text-left hover:bg-bg-secondary/50 transition-colors"
                >
                  <div className={cn('w-7 h-7 rounded-lg flex items-center justify-center', `${category.color}/10`.replace('text-', 'bg-'))}>
                    <Icon className={cn('w-3.5 h-3.5', category.color)} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-text-primary">{category.title}</p>
                    <p className="text-[10px] text-text-tertiary">{category.description}</p>
                  </div>
                  <span className="text-[10px] text-text-tertiary shrink-0">{category.examples.length}</span>
                </button>

                {/* Examples */}
                {isOpen && (
                  <div className="px-5 pb-4 space-y-3">
                    {category.examples.map((ex, i) => (
                      <ExampleCard
                        key={i}
                        example={ex}
                        color={category.color}
                        copied={copiedPrompt === ex.prompt}
                        onCopy={() => handleCopy(ex.prompt)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )
          })}

          {filtered.length === 0 && (
            <div className="flex flex-col items-center justify-center py-16 text-center px-8">
              <Search className="w-8 h-8 text-text-tertiary mb-3" />
              <p className="text-sm text-text-secondary">No matching examples</p>
              <p className="text-xs text-text-tertiary mt-1">Try different keywords</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 px-5 py-3 border-t border-border bg-bg-secondary">
          <p className="text-[10px] text-text-tertiary text-center leading-relaxed">
            Click any example to insert it into the chat input.
            Dex uses the <span className="text-text-secondary font-medium">project-studio skill</span> with 81 tools to execute your requests.
          </p>
        </div>
      </div>
    </>
  )
}

// ─── Example Card ────────────────────────────────────────────────────────────

function ExampleCard({ example, color, copied, onCopy }: {
  example: GuideExample
  color: string
  copied: boolean
  onCopy: () => void
}) {
  return (
    <div className="rounded-xl border border-border bg-bg-secondary/60 overflow-hidden hover:border-border/80 transition-colors">
      {/* Prompt */}
      <div className="flex items-start gap-3 px-4 py-3 bg-bg-tertiary/30">
        <div className="shrink-0 mt-0.5">
          <MessageSquare className={cn('w-3.5 h-3.5', color)} />
        </div>
        <p className="text-sm font-medium text-text-primary flex-1 leading-snug">
          "{example.prompt}"
        </p>
        <button
          type="button"
          onClick={onCopy}
          className={cn(
            'shrink-0 flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium transition-all',
            copied
              ? 'bg-accent-green/10 text-accent-green'
              : 'bg-bg-tertiary text-text-tertiary hover:text-text-primary hover:bg-bg-hover'
          )}
          title="Insert into chat"
        >
          {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Inserted' : 'Use'}
        </button>
      </div>

      {/* What Dex does */}
      <div className="px-4 py-2.5 space-y-2">
        <div>
          <p className="text-[10px] font-semibold text-text-tertiary uppercase tracking-wider mb-1.5">What Dex does</p>
          <ol className="space-y-1">
            {example.what.map((step, i) => (
              <li key={i} className="flex items-start gap-2 text-xs text-text-secondary leading-relaxed">
                <span className="shrink-0 w-4 h-4 rounded-full bg-bg-tertiary flex items-center justify-center text-[9px] text-text-tertiary font-medium mt-0.5">
                  {i + 1}
                </span>
                {step}
              </li>
            ))}
          </ol>
        </div>

        {/* Where you see it */}
        <div>
          <p className="text-[10px] font-semibold text-text-tertiary uppercase tracking-wider mb-1.5">You'll see updates in</p>
          <div className="flex flex-wrap gap-1.5">
            {example.where.map((w, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-bg-tertiary text-[10px] text-text-secondary"
              >
                <span>{w.icon}</span>
                {w.label}
              </span>
            ))}
          </div>
        </div>

        {/* Mode + tip */}
        <div className="flex items-center gap-3 pt-1">
          <span className={cn(
            'text-[10px] font-medium px-2 py-0.5 rounded-full',
            example.mode.includes('Any')
              ? 'bg-bg-tertiary text-text-tertiary'
              : example.mode.includes('Autonomous')
                ? 'bg-accent-cyan/10 text-accent-cyan'
                : 'bg-accent-amber/10 text-accent-amber'
          )}>
            {example.mode}
          </span>
        </div>

        {example.tip && (
          <div className="flex items-start gap-2 mt-1 pt-2 border-t border-border/30">
            <span className="text-[10px]">💡</span>
            <p className="text-[10px] text-text-tertiary leading-relaxed italic">{example.tip}</p>
          </div>
        )}
      </div>
    </div>
  )
}
