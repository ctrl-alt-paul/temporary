/**
 * @module osWorkflowEvidenceService
 * Aggregated evidence, validation, and version data across all members
 * of a workflow. Powers the Evidence / Validation / Versions tabs on the
 * workflow detail page.
 *
 * Pass 2.1 of the visual-parity sweep.
 */
import * as evidenceQuery from './osEvidenceQueryService.js'
import * as resultService from './osValidationResultService.js'
import * as defRepo from '../repos/osDefinitionRepo.js'
import * as resultRepo from '../repos/osValidationResultRepo.js'
import * as attemptRepo from '../repos/osAttemptRepo.js'
import { NotFoundError } from '../utils/errors.js'
import { findWorkflowById } from './osWorkflowRegistry.js'
import { _expandWorkflow } from './osWorkflowQueryService.js'

/**
 * Resolve real (non-missing) definition_ids for a workflow.
 * @returns {{ members: Array<{definition_id: string, key: string, title: string, type: string, role: string}> }}
 */
function resolveMembers(workflowId) {
  const entry = findWorkflowById(workflowId)
  if (!entry) throw new NotFoundError('workflow', workflowId)
  const expanded = _expandWorkflow(entry)
  return expanded.members.filter((m) => !m.missing && m.definition_id)
}

// ─── evidence (attempts) ─────────────────────────────────────────────────

/**
 * Aggregated attempts across all workflow members, newest first.
 * Each attempt row carries a `member_key` and `member_title` so the UI
 * can render per-member sections.
 *
 * To avoid N+1 per-member calls, we collect all validation results
 * linked to any member's definition_id, then deduplicate by attempt_id.
 */
export function getWorkflowEvidence(workflowId, opts = {}) {
  const members = resolveMembers(workflowId)
  const validationMembers = members.filter((m) => m.type === 'validation')

  // Collect all attempt ids that have validation results for any of
  // this workflow's validation definitions. This is the primary link
  // between "an execution attempt" and "a workflow".
  const attemptIdSet = new Set()
  const memberByAttempt = new Map()
  for (const m of validationMembers) {
    const results = resultRepo.findByDefinitionId(m.definition_id)
    for (const r of results) {
      attemptIdSet.add(r.attempt_id)
      if (!memberByAttempt.has(r.attempt_id)) {
        memberByAttempt.set(r.attempt_id, { key: m.key, title: m.title ?? m.key })
      }
    }
  }

  let attempts = [...attemptIdSet]
    .map((id) => attemptRepo.findById(id))
    .filter(Boolean)
    .sort((a, b) => (b.started_at ?? '').localeCompare(a.started_at ?? ''))

  if (opts.limit) attempts = attempts.slice(0, opts.limit)

  return {
    workflow_id: workflowId,
    total_attempts: attemptIdSet.size,
    attempts: attempts.map((row) => {
      const member = memberByAttempt.get(row.id)
      return {
        id: row.id,
        source_type: row.source_type,
        source_id: row.source_id,
        project_id: row.project_id,
        department_id: row.department_id,
        stage: row.stage,
        engine_type: row.engine_type,
        engine_name: row.engine_name,
        model_used: row.model_used,
        status: row.status,
        started_at: row.started_at,
        finished_at: row.finished_at,
        summary: row.summary,
        failure_reason: row.failure_reason,
        cost_usd: row.cost_usd,
        linked_member_key: member?.key ?? null,
        linked_member_title: member?.title ?? null,
      }
    }),
  }
}

// ─── validation summary ──────────────────────────────────────────────────

/**
 * Aggregate pass/fail/partial/not_evaluable and drift classification
 * counts across all validation definitions in the workflow.
 */
export function getWorkflowValidationSummary(workflowId) {
  const members = resolveMembers(workflowId)
  const validationMembers = members.filter((m) => m.type === 'validation')

  const totals = {
    counts: { passed: 0, failed: 0, partial: 0, not_evaluable: 0 },
    total: 0,
    pass_rate: null,
    failure_rate: null,
  }
  const classifications = {
    counts: { execution_issue: 0, playbook_gap: 0, validation_gap: 0, prompt_gap: 0, infra_issue: 0 },
    total_classified: 0,
  }
  const perMember = []

  for (const m of validationMembers) {
    try {
      const status = resultService.getStatusBreakdown(m.definition_id)
      const classif = resultService.getClassificationBreakdown(m.definition_id)
      for (const k of Object.keys(totals.counts)) totals.counts[k] += status.counts[k] ?? 0
      totals.total += status.total
      for (const k of Object.keys(classifications.counts)) {
        classifications.counts[k] += classif.counts[k] ?? 0
      }
      classifications.total_classified += classif.total_classified
      perMember.push({
        definition_id: m.definition_id,
        key: m.key,
        title: m.title ?? m.key,
        status,
        classification: classif,
      })
    } catch {
      // member may have been removed since registry was built — skip
    }
  }

  totals.pass_rate = totals.total > 0 ? totals.counts.passed / totals.total : null
  totals.failure_rate = totals.total > 0 ? totals.counts.failed / totals.total : null

  // Recent failures across all validation defs, newest first
  const recentFailures = []
  for (const m of validationMembers) {
    const rows = resultRepo.listAll
      ? (resultRepo.listAll({ validation_definition_id: m.definition_id, status: 'failed' }) ?? [])
      : []
    for (const row of rows.slice(0, 5)) {
      const attempt = attemptRepo.findById(row.attempt_id)
      recentFailures.push({
        id: row.id,
        validation_definition_id: row.validation_definition_id,
        member_key: m.key,
        member_title: m.title ?? m.key,
        status: row.status,
        classification: row.classification,
        summary: row.summary,
        created_at: row.created_at,
        attempt_summary: attempt ? row.summary : null,
      })
    }
  }
  recentFailures.sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))

  return {
    workflow_id: workflowId,
    validation_member_count: validationMembers.length,
    status: totals,
    classification: classifications,
    per_member: perMember,
    recent_failures: recentFailures.slice(0, 10),
  }
}

// ─── versions ────────────────────────────────────────────────────────────

/**
 * Versions across all non-missing members, most recently published first.
 */
export function getWorkflowVersions(workflowId) {
  const members = resolveMembers(workflowId)
  const allVersions = []
  for (const m of members) {
    const rows = defRepo.findVersionsByDefinition(m.definition_id)
    for (const row of rows) {
      allVersions.push({
        version_id: row.id,
        definition_id: m.definition_id,
        member_key: m.key,
        member_title: m.title ?? m.key,
        member_type: m.type,
        version_number: row.version_number,
        content_format: row.content_format,
        change_summary: row.change_summary,
        created_by: row.created_by,
        created_at: row.created_at,
        published_at: row.published_at,
      })
    }
  }
  allVersions.sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
  return {
    workflow_id: workflowId,
    total_versions: allVersions.length,
    versions: allVersions,
  }
}
