/**
 * @module dex/reviewProjectService
 * review_project orchestrator — fans out Stitch/Rift/Nova/Echo in parallel
 * to review a project, filters their findings by severity, emits tasks
 * for obvious fixes and proposals for improvements, dedupes against
 * existing open proposals, and returns a summary.
 *
 * Prompt assembly (per slice 05 §5b + open-questions.md #1 resolution):
 *   persona/{agent}  +  task-prompt/{agent}/review  +  per-task context
 * Task-type prompt wins on disagreement. Persona is role-wide identity.
 *
 * Spec: docs/dex/phase-e/slice-05-review-project.md, docs/dex/phase-e/10-dex-proposals.md §5.1.
 */
import * as subAgentInvocation from './subAgentInvocation.js'
import * as proposalService from '../proposalService.js'
import * as taskService from '../taskService.js'
import * as projectService from '../projectService.js'
import { loadPrompt } from '../promptLoader.js'
import { getDb } from '../../db/sqlite.js'

const REVIEW_SPECIALISTS = ['stitch', 'rift', 'nova', 'echo']
const DEDUPE_SCORE_FLOOR = 0.8 // §8 gotcha — ≥0.8 = attach, not create

// Severity → routing (obvious = task, improvement/suggestion = proposal, others = log)
const ROUTE_AS_TASK = new Set(['obvious_fix'])
const ROUTE_AS_PROPOSAL = new Set(['improvement', 'suggestion'])

/**
 * Run a full project review: assembles prompts, fans out specialists in
 * parallel, filters + routes findings, returns a summary.
 *
 * @param {string} projectId
 * @param {object} [opts]
 * @param {string} [opts.parentActionId]   parent ledger row id
 * @param {string} [opts.sessionId]        chat session id (for ledger)
 * @returns {Promise<{ok:boolean, summary?:object, error?:string}>}
 */
export async function reviewProject(projectId, opts = {}) {
  if (!projectId) return { ok: false, error: 'project_id_required' }
  const project = projectService.getProject(projectId)
  if (!project) return { ok: false, error: `project_not_found: ${projectId}` }

  const context = buildContext(project)
  const results = await Promise.all(
    REVIEW_SPECIALISTS.map(role => runSpecialist({
      role, context, projectId, project,
      parentActionId: opts.parentActionId,
      sessionId: opts.sessionId,
    })),
  )

  // Flatten findings with their originating role attached
  const allFindings = []
  const specialistErrors = []
  for (const r of results) {
    if (!r.ok) {
      specialistErrors.push({ role: r.role, error: r.error })
      continue
    }
    for (const f of r.findings) allFindings.push({ ...f, role: r.role })
  }

  // Route findings by severity
  const routed = routeFindings(allFindings, project)

  // Emit tasks + proposals
  const emitted = { tasks: [], proposals: [], attached: [] }
  for (const item of routed.tasks) {
    try {
      const t = taskService.createTask({
        project_id: projectId,
        department_id: inferDepartmentForRole(item.role),
        title: item.title,
        description: item.recommendation || '',
        stage: 'build',
        priority: 'medium',
        task_type: 'feature',
      })
      emitted.tasks.push({ id: t.id, role: item.role, title: t.title })
    } catch (err) {
      specialistErrors.push({ role: item.role, error: `task_create_failed: ${err.message}` })
    }
  }
  for (const item of routed.proposals) {
    try {
      const existingMatch = findExistingProposalMatch(projectId, item)
      if (existingMatch) {
        proposalService.attachEvidence(existingMatch.id, {
          kind: 'note',
          value: item.evidence || item.title,
          note: `dex_project_review rerun (${item.role}): ${item.title}`,
        })
        emitted.attached.push({ id: existingMatch.id, role: item.role, title: item.title })
      } else {
        // proposals.recommendation is a validation-flow enum (explore/build/
        // watch/skip); the specialist's free-text fix belongs in
        // recommendation_rationale + summary instead.
        const p = proposalService.createProposal({
          title: item.title,
          summary: item.recommendation || item.title,
          type: 'project_enhancement',
          source: 'dex_project_review',
          target_project_id: projectId,
          signal_strength: severityToSignal(item.severity),
          recommendation_rationale: item.recommendation || null,
          evidence_json: item.evidence ? [{ kind: 'note', value: item.evidence }] : null,
        })
        emitted.proposals.push({ id: p.id, role: item.role, title: p.title })
      }
    } catch (err) {
      specialistErrors.push({ role: item.role, error: `proposal_create_failed: ${err.message}` })
    }
  }

  // TODO slice 6 — cancel the project_completion monitor if review was
  // triggered from the completion hook. Integration point left bare so
  // slice 6 can wire it without re-opening this file's shape.

  return {
    ok: true,
    summary: {
      project_id: projectId,
      project_name: project.name,
      findings_total: allFindings.length,
      tasks_created: emitted.tasks.length,
      proposals_created: emitted.proposals.length,
      proposals_attached: emitted.attached.length,
      skipped_low_signal: routed.skipped.length,
      specialist_errors: specialistErrors,
      emitted,
    },
  }
}

// ─── Internals ────────────────────────────────────────────────────────────

function buildContext(project) {
  const path = resolveProjectPath(project.path)
  const db = getDb()
  const recentTasks = db.prepare(
    `SELECT title, stage, status FROM tasks WHERE project_id = ? ORDER BY created_at DESC LIMIT 20`,
  ).all(project.id)
  const recentDeliverables = db.prepare(
    `SELECT summary, created_at FROM task_deliverables WHERE project_id = ? ORDER BY created_at DESC LIMIT 10`,
  ).all(project.id)
  return { project_path: path, recent_tasks: recentTasks, recent_deliverables: recentDeliverables }
}

function resolveProjectPath(p) {
  if (!p) return null
  if (p.startsWith('~')) return p.replace(/^~/, process.env.HOME || '')
  return p
}

async function runSpecialist({ role, context, projectId, project, parentActionId, sessionId }) {
  const persona = loadPrompt(`persona/${role}`, '')
  const reviewPrompt = loadPrompt(`task-prompt/${role}/review`, '')
  // Task-type wins on disagreement per the layering contract. Order here
  // puts persona first (identity), then the review instruction.
  const prompt = assemblePrompt({ persona, reviewPrompt, context })

  const result = await subAgentInvocation.invokeSubAgent({
    agentKey: role,
    taskType: 'review',
    prompt,
    projectId,
    projectPath: context.project_path,
    parentActionId,
    sessionId,
  })

  if (!result.ok) {
    return { ok: false, role, error: result.error || result.reason || 'invocation_failed' }
  }

  const findings = parseFindings(result.output?.summary || '')
  return { ok: true, role, findings }
}

/**
 * Assemble the final prompt. Persona loads first as role-wide identity;
 * the review task-type prompt layers on; per-task context is injected
 * into the task-prompt's `{project_path}` placeholder plus appended as
 * structured metadata.
 */
export function assemblePrompt({ persona, reviewPrompt, context }) {
  const injected = reviewPrompt.replace('{project_path}', context.project_path || '(unknown)')
  const contextBlock = `\n\nRecent tasks: ${JSON.stringify(context.recent_tasks || [])}`
    + `\nRecent deliverables: ${JSON.stringify(context.recent_deliverables || [])}`
  return [persona, injected, contextBlock].filter(Boolean).join('\n\n')
}

/**
 * Pull a JSON array of findings out of a specialist's transcript. Looks
 * for a fenced ```json … ``` block first; falls back to a bare JSON array.
 * Returns [] on any parse failure.
 */
export function parseFindings(text) {
  if (!text) return []
  const fence = text.match(/```json\s*([\s\S]*?)```/)
  const raw = fence ? fence[1] : text
  const start = raw.indexOf('[')
  const end = raw.lastIndexOf(']')
  if (start < 0 || end < 0 || end <= start) return []
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1))
    if (!Array.isArray(parsed)) return []
    return parsed.filter(f => f && typeof f === 'object' && f.severity && f.title)
  } catch {
    return []
  }
}

export function routeFindings(findings, _project) {
  const tasks = [], proposals = [], skipped = []
  for (const f of findings) {
    if (ROUTE_AS_TASK.has(f.severity)) tasks.push(f)
    else if (ROUTE_AS_PROPOSAL.has(f.severity)) proposals.push(f)
    else skipped.push(f)
  }
  return { tasks, proposals, skipped }
}

function severityToSignal(severity) {
  if (severity === 'obvious_fix' || severity === 'improvement') return 'strong'
  if (severity === 'suggestion') return 'moderate'
  return 'weak'
}

function inferDepartmentForRole(role) {
  // Used only when emitting tasks from review findings. Keeps the
  // department→specialist mapping honest for downstream task routing.
  if (role === 'nova') return 'design'
  if (role === 'rift') return 'qa'
  if (role === 'echo') return 'ops'
  return 'engineering' // stitch / stride / knox
}

/**
 * Find an open dex_project_review proposal for the same project whose
 * similarity cache includes a match ≥ DEDUPE_SCORE_FLOOR against the
 * candidate title. Returns the existing row or null.
 * §8: dedupe by attaching evidence instead of creating a duplicate.
 */
function findExistingProposalMatch(projectId, candidate) {
  try {
    const rows = getDb().prepare(
      `SELECT id, title, similar_to_json FROM proposals
        WHERE target_project_id = ? AND source = 'dex_project_review'
          AND status IN ('pending','approved')`,
    ).all(projectId)
    // Simple title-overlap check (Jaccard-style token set)
    const cTokens = tokeniseTitle(candidate.title)
    if (cTokens.size === 0) return null
    for (const r of rows) {
      const score = jaccard(cTokens, tokeniseTitle(r.title))
      if (score >= DEDUPE_SCORE_FLOOR) return r
    }
    return null
  } catch {
    return null
  }
}

function tokeniseTitle(s) {
  const out = new Set()
  if (!s) return out
  for (const tok of String(s).toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (tok.length > 2) out.add(tok)
  }
  return out
}

function jaccard(a, b) {
  if (a.size === 0 && b.size === 0) return 0
  let inter = 0
  for (const t of a) if (b.has(t)) inter++
  const union = a.size + b.size - inter
  return union === 0 ? 0 : inter / union
}
