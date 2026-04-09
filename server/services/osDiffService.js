/**
 * @module osDiffService
 * Generates a structured diff payload between two OS definition versions.
 * Output is renderable by the future Phase 4 management UI without coupling
 * the backend to a specific diff library.
 *
 * Strategy: line-level LCS diff. JSON content is canonicalised
 * (parse + pretty-print) before diffing so semantically equal payloads
 * compare as unchanged regardless of formatting drift.
 *
 * Phase 2 Task 04 — backs GET /api/os/definition-versions/:id/diff
 */
import * as defRepo from '../repos/osDefinitionRepo.js'
import * as versionService from './osVersionService.js'
import { NotFoundError, ValidationError } from '../utils/errors.js'

/**
 * Diff a version against a baseline.
 *
 * @param {string} versionId head version id
 * @param {object} [opts]
 * @param {'published'} [opts.against='published'] only `published` is supported in Phase 2
 * @returns {{
 *   definition: object,
 *   base: object | null,
 *   head: object,
 *   format: string,
 *   same: boolean,
 *   lines: { kind: 'unchanged'|'added'|'removed', line: string }[],
 *   summary: { added: number, removed: number, unchanged: number },
 * }}
 */
export function diffVersion(versionId, opts = {}) {
  const against = opts.against ?? 'published'
  if (against !== 'published') {
    throw new ValidationError(`unsupported diff baseline '${against}'; only 'published' is supported`)
  }

  const head = versionService.getVersion(versionId)
  const definition = defRepo.findById(head.definition_id)
  if (!definition) throw new NotFoundError('definition', head.definition_id)

  const base = currentPublishedVersion(definition, head)

  const headBody = canonicalise(head.content_body, head.content_format)
  const baseBody = base ? canonicalise(base.content_body, base.content_format) : ''

  const lines = lineDiff(baseBody, headBody)
  const summary = summarise(lines)

  return {
    definition: { id: definition.id, key: definition.key, type: definition.definition_type },
    base: base ? trimVersion(base) : null,
    head: trimVersion(head),
    format: head.content_format,
    same: summary.added === 0 && summary.removed === 0,
    lines,
    summary,
  }
}

// ─── helpers ────────────────────────────────────────────────────────────────

function currentPublishedVersion(definition, head) {
  if (!definition.current_version_id) return null
  // If the head IS the current published, diffing it against itself yields no changes.
  const current = defRepo.findVersionById(definition.current_version_id)
  if (!current) return null
  return current
}

function canonicalise(body, format) {
  if (body == null) return ''
  if (format !== 'json') return body
  try {
    return JSON.stringify(JSON.parse(body), null, 2)
  } catch {
    return body
  }
}

/** Line-level LCS diff. Returns ordered ops. */
function lineDiff(a, b) {
  const aLines = a === '' ? [] : a.split('\n')
  const bLines = b === '' ? [] : b.split('\n')
  const m = aLines.length
  const n = bLines.length
  // dp[i][j] = LCS length of aLines[i..] and bLines[j..]
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0))
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (aLines[i] === bLines[j]) dp[i][j] = dp[i + 1][j + 1] + 1
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const ops = []
  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (aLines[i] === bLines[j]) {
      ops.push({ kind: 'unchanged', line: aLines[i] })
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ kind: 'removed', line: aLines[i] })
      i++
    } else {
      ops.push({ kind: 'added', line: bLines[j] })
      j++
    }
  }
  while (i < m) ops.push({ kind: 'removed', line: aLines[i++] })
  while (j < n) ops.push({ kind: 'added', line: bLines[j++] })
  return ops
}

function summarise(lines) {
  const summary = { added: 0, removed: 0, unchanged: 0 }
  for (const op of lines) summary[op.kind]++
  return summary
}

function trimVersion(v) {
  return {
    id: v.id,
    version_number: v.version_number,
    content_format: v.content_format,
    published_at: v.published_at,
    created_at: v.created_at,
    change_summary: v.change_summary,
  }
}
