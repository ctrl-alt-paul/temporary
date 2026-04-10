/**
 * @module osCliReviewService
 * Dispatches workflow reviews to CLI agents (Claude Code, Codex, Cursor).
 *
 * The CLI agent has full filesystem access, can trace execution flow
 * through the actual source code, and can run tests to verify changes.
 *
 * Three phases:
 *   1. Review (read-only) — agent reads files, reports findings as JSON
 *   2. Apply (write-enabled, same session) — agent edits files, runs tests
 *   3. Verify (optional, new session) — independent agent checks changes
 *
 * All phases are fire-and-forget server jobs. The frontend polls the
 * review record for status updates.
 */
import { randomUUID } from 'node:crypto'
import { spawnCliEngine } from './cliEngineService.js'
import { ensureCliLogsDir, getTranscriptPath } from './transcriptService.js'
import * as repo from '../repos/osWorkflowReviewRepo.js'
import { NotFoundError } from '../utils/errors.js'
import { findWorkflowById } from './osWorkflowRegistry.js'

const REVIEW_TIMEOUT_MS = 10 * 60 * 1000  // 10 min
const APPLY_TIMEOUT_MS = 15 * 60 * 1000   // 15 min

/** Get the project root path (parent of the server directory). */
function getProjectPath() {
  return process.cwd()
}

// ─── prompts ─────────────────────────────────────────────────────────────

function buildReviewPrompt(workflow) {
  const isTask = workflow.category === 'task'
  const dept = workflow.department ?? 'unknown'

  return `You are reviewing the "${workflow.title}" workflow in this project.

Your job: find contradictions, gaps, missing instructions, and cross-file issues across the playbooks, prompts, validations, and parser contracts that make up this workflow.

## How to investigate

1. Read server/services/osWorkflowRegistry.js — find the "${workflow.id}" entry and its execution_flow description. This tells you the runtime pipeline.
2. Read the actual source files referenced by this workflow:${isTask ? `
   - server/prompts/taskPromptBuilder.js — how the prompt is assembled for ${dept} ${workflow.task_type ?? ''} tasks
   - docs/project-studio/playbooks/${dept}/ — the playbook .md files
   - server/services/taskRunnerService.js — execution flow, stall detection, validation loop
   - server/services/orchestratorService.js — playbook assembly (assemblePlaybook function)
   - server/services/validationService.js — post-completion validation checks
   - server/services/cliTaskRunner.js — CLI engine path (different from OC gateway)` : `
   - Find the service file that orchestrates this workflow (check the execution_flow description)`}
3. Trace which files are alternatives (e.g. testing-static vs testing-service selected by runtime type, or OC prompt vs CLI prompt selected by engine type) — these are NOT all used at the same time
4. Trace which files the agent sees in its prompt vs which run server-side after completion
5. Check that playbook instructions ALIGN with what validations check and what parser contracts expect

## CRITICAL: Shared files

${isTask ? `Many files in this workflow are shared across ALL ${dept} task types (not just ${workflow.task_type ?? 'this type'}):
- docs/project-studio/playbooks/${dept}/common.md — shared by ALL ${dept} tasks
- task-prompt/engineering and task-prompt/cli — shared by ALL task types
- validation/task-completion — runs for ALL task types
- validation/nudge-and-timeout — runs for ALL task types
- All parser contracts — shared across ALL task types

**If you propose a change to a shared file, verify it works for ALL task types that use it, not just ${workflow.task_type ?? 'this type'}.** Read the other playbooks in docs/project-studio/playbooks/${dept}/ to check for conflicts.` : `Check whether any members of this workflow are also used by other workflows. Read server/services/osWorkflowRegistry.js to find cross-references.`}

## What to look for

- Playbook tells the agent to do X, but validation doesn't check for X (gap)
- Validation checks for X, but playbook never instructs the agent to produce X (mismatch)
- Parser contract expects format Y, but playbook doesn't tell the agent to use format Y (format mismatch)
- Contradictions between shared rules (common.md) and task-specific playbook
- CLI engine path strips something (like TASK_COMPLETE) but validation still expects it
- Hard-coded values that should be variables (ports, paths, thresholds)

## Output format

Output your findings as JSON wrapped in <recommendations> tags:

<recommendations>
{
  "recommendations": [
    {
      "id": "r1",
      "kind": "edit_content|add_section|remove_section|note|rewrite",
      "title": "Short title",
      "description": "Detailed explanation. State which files are affected and whether the file is shared across other workflows.",
      "target_file": "path/to/file.js or path/to/file.md",
      "target_lines": "45-67",
      "shared_impact": "Affects all engineering task types" or null
    }
  ]
}
</recommendations>

Maximum 15 recommendations. If the workflow looks healthy, return an empty array.
Be specific — reference exact file paths, line numbers, and quote the problematic text.`
}

function buildApplyPrompt(acceptedRecs, feedback) {
  let prompt = `The user has reviewed your recommendations and approved these changes:\n\n`

  for (const rec of acceptedRecs) {
    prompt += `## [${rec.kind}] ${rec.title}\n`
    prompt += `Target: ${rec.target_file ?? 'see description'}\n`
    prompt += `${rec.description}\n\n`
  }

  if (feedback) {
    prompt += `\n## ⚠️ Previous attempt had issues\n`
    prompt += `Fix these problems from the last verification:\n`
    if (feedback.file_issues) {
      for (const fi of feedback.file_issues) {
        prompt += `### ${fi.definition_key}\n`
        for (const issue of fi.issues) prompt += `- ${issue}\n`
      }
    }
    if (feedback.cross_file_issues?.length) {
      prompt += `### Cross-file issues\n`
      for (const issue of feedback.cross_file_issues) prompt += `- ${issue}\n`
    }
    prompt += '\n'
  }

  prompt += `## Instructions

1. Edit each target file to implement the approved change
2. If a file is shared across multiple workflows (e.g. engineering/common, validation/task-completion), verify the change works for ALL consuming workflows — read the other playbooks/services that reference it
3. If you change a playbook's required output format, check that the corresponding validation and parser contract still match
4. If you change a validation check, verify the playbook tells the agent to produce what the validation expects
5. After all edits, run the test suite: PATH=/home/linuxbrew/.linuxbrew/bin:$PATH npx vitest run
6. If tests fail, fix the issues
7. Report which files you changed and whether any are shared files

Output a summary when done:
<changes>
{
  "files_changed": ["path/to/file1.js", "path/to/file2.md"],
  "shared_files_changed": ["path/to/shared_file.md"],
  "tests_passed": true,
  "test_output_summary": "N tests passing"
}
</changes>`

  return prompt
}

function buildVerifyPrompt() {
  return `A previous agent just made changes to workflow files in this project.

Your job: independently verify the changes are correct and don't break other workflows.

## Steps

1. Run: git diff to see all uncommitted changes
2. Read each changed file in full
3. For each changed file, check:
   a. Is it a SHARED file? Read server/services/osWorkflowRegistry.js to see if other workflows reference it
   b. If shared: read the OTHER playbooks/services that use this file and verify the change is compatible
   c. Does the change to a playbook align with what validations check? (Read server/services/validationService.js)
   d. Does the change to a playbook align with parser contract expectations? (Check marker formats, regex patterns)
   e. If a validation was changed, does the playbook tell agents to produce what the validation now expects?
4. Check cross-file consistency — if File A now requires a new section, does the validator in File B check for it?
5. Run the test suite: PATH=/home/linuxbrew/.linuxbrew/bin:$PATH npx vitest run
6. Check for any runtime errors, missing imports, or broken references

## Output

Output your verdict:
<verification>
{
  "files": [
    {"file": "path/to/file.js", "verdict": "pass|has_issues", "issues": [], "shared_with": ["list of other workflows using this file"]}
  ],
  "cross_file": {"verdict": "pass|has_issues", "issues": []},
  "cross_workflow": {"verdict": "pass|has_issues", "issues": ["changes to shared file X break workflow Y because..."]},
  "tests": {"passed": true, "output_summary": "..."}
}
</verification>`
}

// ─── review dispatch ─────────────────────────────────────────────────────

/**
 * Start a read-only CLI review. The agent reads files and reports findings.
 * Fire-and-forget — updates the review record on completion.
 *
 * @param {string} reviewId — existing review record to update
 * @param {object} opts
 * @param {string} opts.engine — 'claude-code' | 'cursor'
 * @param {string} [opts.model]
 */
export async function dispatchReview(reviewId, opts = {}) {
  const row = repo.findById(reviewId)
  if (!row) throw new NotFoundError('workflow_review', reviewId)

  const workflow = findWorkflowById(row.workflow_id)
  if (!workflow) throw new NotFoundError('workflow', row.workflow_id)

  const engine = opts.engine ?? 'claude-code'
  const model = opts.model ?? null
  const prompt = buildReviewPrompt(workflow)

  repo.updateFields(reviewId, {
    status: 'running',
    progress_text: `Review starting (${engine})…`,
  })

  // Fire and forget
  runReviewJob(reviewId, engine, model, prompt).catch((err) => {
    repo.updateFields(reviewId, {
      status: 'failed',
      progress_text: null,
      error_message: err.message ?? 'Review dispatch failed',
    })
  })
}

async function runReviewJob(reviewId, engine, model, prompt) {
  const taskId = `review-${reviewId.slice(0, 8)}`

  const result = await spawnCliEngine(engine, {
    projectPath: getProjectPath(),
    prompt,
    model,
    timeout: REVIEW_TIMEOUT_MS,
    allowedTools: 'Read,Bash',  // read-only
    taskId,
    attempt: 1,
    onProgress: (type, message) => {
      repo.updateFields(reviewId, { progress_text: message ?? `Reviewing (${type})…` })
    },
  })

  if (result.error) {
    repo.updateFields(reviewId, {
      status: 'failed',
      error_message: result.error,
      progress_text: null,
      session_key: result.sessionId,
    })
    return
  }

  // Parse recommendations from the agent's output
  const recs = parseRecommendationsFromOutput(result.result)

  repo.updateFields(reviewId, {
    status: 'completed',
    source: 'cli',
    raw_text: result.result,
    recommendations: JSON.stringify(recs),
    report_markdown: generateMarkdownReport(recs),
    session_key: result.sessionId,
    progress_text: null,
    usage: JSON.stringify(result.usage ?? {}),
    completed_at: new Date().toISOString(),
  })
}

// ─── apply dispatch ──────────────────────────────────────────────────────

/**
 * Continue the review session with write permissions. The agent makes
 * the actual file changes and runs tests.
 */
export async function dispatchApply(reviewId, acceptedIds, opts = {}) {
  const row = repo.findById(reviewId)
  if (!row) throw new NotFoundError('workflow_review', reviewId)

  const allRecs = safeParse(row.recommendations) ?? []
  const accepted = allRecs.filter((r) => acceptedIds.includes(r.id))
  if (accepted.length === 0) {
    throw Object.assign(new Error('No accepted recommendations'), { code: 'NO_RECOMMENDATIONS' })
  }

  const engine = opts.engine ?? 'claude-code'
  const model = opts.model ?? null
  const feedback = safeParse(row.feedback_json)
  const prompt = buildApplyPrompt(accepted, feedback)

  repo.updateFields(reviewId, {
    status: 'generating',
    progress_text: `Applying changes (${engine})…`,
    iteration: (row.iteration ?? 0) + 1,
  })

  runApplyJob(reviewId, engine, model, prompt, row.session_key).catch((err) => {
    repo.updateFields(reviewId, {
      status: 'completed',
      progress_text: null,
      error_message: err.message ?? 'Apply dispatch failed',
    })
  })
}

async function runApplyJob(reviewId, engine, model, prompt, reviewSessionId) {
  const taskId = `apply-${reviewId.slice(0, 8)}`

  const result = await spawnCliEngine(engine, {
    projectPath: getProjectPath(),
    prompt,
    model,
    timeout: APPLY_TIMEOUT_MS,
    taskId,
    attempt: 2,
    resumeSessionId: reviewSessionId,  // Continue the review session
    onProgress: (type, message) => {
      repo.updateFields(reviewId, { progress_text: message ?? `Applying (${type})…` })
    },
  })

  if (result.error) {
    repo.updateFields(reviewId, {
      status: 'completed',
      error_message: result.error,
      progress_text: null,
    })
    return
  }

  // Parse the changes summary from agent output
  const changes = parseChangesFromOutput(result.result)

  repo.updateFields(reviewId, {
    status: 'completed',
    changes_json: JSON.stringify(changes),
    progress_text: null,
    feedback_json: null,
  })
}

// ─── verify dispatch ─────────────────────────────────────────────────────

/**
 * Dispatch an independent verification agent. New session (different
 * agent/model for an independent check).
 */
export async function dispatchVerify(reviewId, opts = {}) {
  const row = repo.findById(reviewId)
  if (!row) throw new NotFoundError('workflow_review', reviewId)

  const engine = opts.engine ?? 'claude-code'
  const model = opts.model ?? null
  const prompt = buildVerifyPrompt()

  repo.updateFields(reviewId, {
    progress_text: `Verifying changes (${engine})…`,
  })

  runVerifyJob(reviewId, engine, model, prompt).catch((err) => {
    repo.updateFields(reviewId, {
      progress_text: null,
      error_message: err.message ?? 'Verify dispatch failed',
    })
  })
}

async function runVerifyJob(reviewId, engine, model, prompt) {
  const taskId = `verify-${reviewId.slice(0, 8)}`

  const result = await spawnCliEngine(engine, {
    projectPath: getProjectPath(),
    prompt,
    model,
    timeout: REVIEW_TIMEOUT_MS,
    taskId,
    attempt: 1,
    onProgress: (type, message) => {
      repo.updateFields(reviewId, { progress_text: message ?? `Verifying (${type})…` })
    },
  })

  const verification = parseVerificationFromOutput(result.result ?? '')

  // If issues found, store as feedback for regenerate loop
  if (!verification.all_pass) {
    const feedback = {
      file_issues: verification.files?.filter((f) => f.verdict === 'has_issues').map((f) => ({
        definition_key: f.file,
        issues: f.issues ?? [],
      })) ?? [],
      cross_file_issues: verification.cross_file?.issues ?? [],
    }
    repo.updateFields(reviewId, {
      verify_changes_json: JSON.stringify(verification),
      feedback_json: JSON.stringify(feedback),
      progress_text: null,
    })
  } else {
    repo.updateFields(reviewId, {
      verify_changes_json: JSON.stringify(verification),
      feedback_json: null,
      progress_text: null,
    })
  }
}

// ─── output parsers ──────────────────────────────────────────────────────

function parseRecommendationsFromOutput(text) {
  if (!text) return []
  const match = text.match(/<recommendations>([\s\S]*?)<\/recommendations>/i)
  if (!match) return []
  try {
    const parsed = JSON.parse(match[1].trim())
    return Array.isArray(parsed?.recommendations) ? parsed.recommendations : []
  } catch { return [] }
}

function parseChangesFromOutput(text) {
  if (!text) return { files_changed: [], tests_passed: false }
  const match = text.match(/<changes>([\s\S]*?)<\/changes>/i)
  if (!match) return { files_changed: [], tests_passed: false, raw_text: text }
  try {
    return { ...JSON.parse(match[1].trim()), raw_text: text }
  } catch { return { files_changed: [], tests_passed: false, raw_text: text } }
}

function parseVerificationFromOutput(text) {
  if (!text) return { files: [], cross_file: null, all_pass: false }
  const match = text.match(/<verification>([\s\S]*?)<\/verification>/i)
  if (!match) return { files: [], cross_file: null, all_pass: false, raw_text: text }
  try {
    const parsed = JSON.parse(match[1].trim())
    const files = parsed.files ?? []
    const crossFile = parsed.cross_file ?? null
    const testsPass = parsed.tests?.passed !== false
    const allFilesPass = files.every((f) => f.verdict === 'pass')
    const crossFilePass = !crossFile || crossFile.verdict === 'pass'
    return {
      files,
      cross_file: crossFile,
      tests: parsed.tests ?? null,
      all_pass: allFilesPass && crossFilePass && testsPass,
      raw_text: text,
    }
  } catch { return { files: [], cross_file: null, all_pass: false, raw_text: text } }
}

function generateMarkdownReport(recs) {
  if (recs.length === 0) return '# Review Summary\n\nNo issues found. The workflow looks healthy.'
  const lines = ['# Review Summary', '', `Found **${recs.length}** issue${recs.length !== 1 ? 's' : ''}.`, '']
  for (const rec of recs) {
    lines.push(`- **[${rec.kind}]** ${rec.title}`)
    if (rec.target_file) lines.push(`  File: \`${rec.target_file}\``)
  }
  return lines.join('\n')
}

// ─── registry update ─────────────────────────────────────────────────────

/**
 * Dispatch a CLI agent to read the runtime code and update the workflow
 * registry + importer files to reflect reality.
 */
export async function dispatchRegistryUpdate(opts = {}) {
  const engine = opts.engine ?? 'claude-code'
  const model = opts.model ?? null
  const taskId = `registry-update-${Date.now()}`

  const prompt = `You need to update the workflow registry to accurately reflect the actual codebase.

## Step 1: Read the current registry
Read server/services/osWorkflowRegistry.js to understand the structure (TASK_WORKFLOWS, OPERATIONAL_WORKFLOWS, META_WORKFLOWS, DEPARTMENT_DEFAULTS, cross-cutting validations/contracts).

## Step 2: Trace ALL execution paths

### Task workflows (departments × task types)
- server/prompts/taskPromptBuilder.js — how prompts are assembled per department/task type
- server/services/taskRunnerService.js — task execution flow, stall detection, validation loop
- server/services/orchestratorService.js — playbook assembly (assemblePlaybook), validation (processEngineeringCompletion, validateTaskCompletion)
- server/services/validationService.js — post-completion validation checks
- server/services/cliTaskRunner.js — CLI engine task execution (different flow than OC)
- docs/project-studio/playbooks/ — all playbook .md files

### Operational workflows (each has its own execution model)
- server/services/projectChatService.js + server/services/projectChatPromptBuilder.js — Project Chat
- server/services/ideasLabService.js — Ideas Lab
- server/services/marketValidationService.js — Market Validation
- server/services/scanService.js — Discovery Scans
- server/services/dexReviewService.js — Dex Review
- server/services/pipelineExecutor.js — Pipeline Execution
- server/services/gateService.js — Stage Gate Validation
- server/services/qaBugRoutingService.js — QA Bug Routing
- server/services/planService.js — Spec → Task Creation (TASK_PLAN/PROJECT_META parsing)
- server/services/schedulerService.js — Scheduler/Governance

### Meta workflows
- server/services/osAiReviewService.js + server/services/osCliReviewService.js — AI Review system
- server/services/osWorkflowAiReview.js — workflow-level review
- server/services/osImportAiPrompts.js + server/services/osImportVerificationPrompts.js — managed AI prompts

### Parser contracts — find ALL marker/parsing patterns
Search for regex patterns, marker strings (like TASK_COMPLETE, TASK_PLAN, PS_EXTRACT, BUG_FIXES etc.), and structured output schemas across the codebase.

## Step 3: Update the registry

Update server/services/osWorkflowRegistry.js so that:
- Every workflow has the correct member files (keys matching os_definitions rows)
- The execution_flow field accurately describes the runtime pipeline
- Alternatives (testing-static vs testing-service, OC vs CLI prompt) are annotated in DEPARTMENT_DEFAULTS
- Cross-cutting validations and contracts are complete
- Operational workflows have correct members + contracts
- Any new files, prompts, validations, or parser contracts discovered in the code are added
- Any stale entries that no longer exist in the code are removed
- The AI Review workflow includes all review/verification prompt definitions
- Cross-workflow connections are documented (e.g. "Spec → Task Creation" creates tasks that run through task workflows; "Task Completion Enforcement" runs DURING task workflows)
- For task workflows: DEPARTMENT_DEFAULTS must annotate alternatives with comments (e.g. "// alt: OC gateway path" and "// alt: CLI engine path")
- The query service uses 'condition' and 'variant_group' fields on members to show alternatives in the UI. The expandTaskWorkflow function in osWorkflowQueryService.js adds these — verify they match reality

## Step 4: Update importers if needed

If new definition files need to be imported, update:
- server/services/osInventoryImporter.js (main importer)
- server/services/osImportPrompts.js, osImportValidations.js, osImportContracts.js, osImportPlaybooks.js, osImportScheduler.js, osImportAiPrompts.js, osImportVerificationPrompts.js

## Step 5: Verify

Run: npx vitest run tests/os-workflow-api.test.ts to verify the registry is valid.
Run: npx vitest run tests/os-importer.test.ts to verify imports work.`

  // Fire and forget — runs in background, route returns immediately
  spawnCliEngine(engine, {
    projectPath: getProjectPath(),
    prompt,
    model,
    timeout: 20 * 60 * 1000, // 20 min — registry scan is thorough
    taskId,
    attempt: 1,
  }).then((result) => {
    console.log(`[RegistryUpdate] ${result.error ? 'Failed' : 'Completed'}:`, result.error ?? 'success')
  }).catch((err) => {
    console.error('[RegistryUpdate] Dispatch error:', err.message)
  })

  return { status: 'started', task_id: taskId }
}

function safeParse(json) {
  if (!json) return null
  try { return JSON.parse(json) } catch { return null }
}
