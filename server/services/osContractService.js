/**
 * @module osContractService
 * Managed parser/marker contracts as first-class definitions. Wraps the
 * Phase 1 contract repo and the Phase 2 definition + version lifecycle so
 * contracts can be drafted, published, queried, and deactivated through a
 * single coherent service.
 *
 * Phase 2 Task 03 of the Validation/Playbooks/Prompts OS — additive only.
 * The runtime parsers (taskRunnerService, planService, canvasExtractor, ...)
 * still own contract enforcement. This service exposes the contracts as
 * inspectable, versioned data; runtime cutover happens in Phase 5.
 *
 * Spec: docs/validation_playbooks_prompts_os/tasks/phase-2-definition-layer/03-implement-parser-contract-definition-support.md
 */
import { randomUUID } from 'node:crypto'
import * as contractRepo from '../repos/osContractRepo.js'
import * as defRepo from '../repos/osDefinitionRepo.js'
import * as defService from './osDefinitionService.js'
import * as versionService from './osVersionService.js'
import { parseContractSpec } from './osParserContractSpec.js'
import { NotFoundError, ValidationError, ConflictError } from '../utils/errors.js'

/**
 * Create a new managed parser contract: definition shell + first draft
 * version + (inactive) os_parser_contracts row tied to the draft. The
 * contract row only becomes active when the draft is published.
 *
 * @param {object} input
 * @param {string} input.contract_key e.g. 'TASK_COMPLETE'
 * @param {string} input.title
 * @param {string} [input.owner_domain]
 * @param {string} [input.marker_format]
 * @param {string} [input.pattern]
 * @param {object} [input.schema]
 * @param {object} [input.failure_protocol]
 * @param {object} [input.side_effects]
 * @param {string} [input.parsed_by]
 * @param {string} [input.created_by]
 */
export function createContractDefinition(input) {
  if (!input?.contract_key) throw new ValidationError('contract_key is required')
  if (!input?.title)        throw new ValidationError('title is required')
  if (contractRepo.findActiveByKey(input.contract_key)) {
    throw new ConflictError(
      `parser contract '${input.contract_key}' is already active; deactivate or update the existing definition`
    )
  }

  const definition = defService.createDefinition({
    definition_type: 'parser_contract',
    key: keyFor(input.contract_key),
    title: input.title,
    owner_domain: input.owner_domain ?? null,
  })

  const version = versionService.createDraft(definition.id, {
    content_body: serialiseContent(input),
    content_format: 'json',
    metadata: { contract_key: input.contract_key, parsed_by: input.parsed_by ?? null },
    change_summary: 'initial draft',
    created_by: input.created_by ?? null,
  })

  return { definition, version }
}

/**
 * Publish a parser contract draft. Calls the version-lifecycle publish, then
 * upserts the os_parser_contracts row to point at the now-active definition
 * with the latest metadata. Existing active contract rows for the same key
 * are updated in place (the row is the current-state pointer; full history
 * lives on os_definition_versions).
 */
export function publishContract(versionId) {
  const version = versionService.getVersion(versionId)
  if (version.published_at) {
    throw new ConflictError(`version ${versionId} is already published`)
  }
  const definition = defRepo.findById(version.definition_id)
  if (!definition || definition.definition_type !== 'parser_contract') {
    throw new ValidationError(`version ${versionId} does not belong to a parser_contract definition`)
  }

  // Strict shape validation BEFORE publishDraft so a malformed spec never
  // touches the active row.
  parseContractSpec(version.content_body, { strict: true })

  const published = versionService.publishDraft(versionId)
  const spec = parseContent(published.content_body)
  syncContractRow(definition.id, spec)
  return findContractByKey(spec.contract_key)
}

/**
 * Look up the active contract by `contract_key`. Returns
 * `{ contract, definition, current_version }` or `null` when no active
 * contract row exists for that key.
 */
export function findContractByKey(contractKey) {
  const contract = contractRepo.findActiveByKey(contractKey)
  if (!contract) return null
  const definition = defRepo.findById(contract.definition_id)
  const current_version = definition?.current_version_id
    ? defRepo.findVersionById(definition.current_version_id)
    : null
  return { contract, definition, current_version }
}

/** List parser contract rows. */
export function listContracts(filters = {}) {
  return contractRepo.listAll(filters)
}

/**
 * Update an unpublished draft for an existing parser contract. The draft is
 * created on-demand if none exists. Wraps the version service so the same
 * single-draft invariant applies.
 *
 * @param {string} contractKey
 * @param {object} updates partial spec — see createContractDefinition input
 */
export function editContractDraft(contractKey, updates = {}) {
  const active = findContractByKey(contractKey)
  if (!active) throw new NotFoundError('parser_contract', contractKey)

  let draft = versionService.findDraft(active.definition.id)
  if (!draft) {
    draft = versionService.createDraft(active.definition.id, {
      content_format: 'json',
      change_summary: updates.change_summary ?? 'edit contract metadata',
    })
  }
  const merged = { ...parseContent(draft.content_body), ...updates }
  return versionService.updateDraft(draft.id, {
    content_body: serialiseContent(merged),
    metadata: { contract_key: contractKey, parsed_by: merged.parsed_by ?? null },
    change_summary: updates.change_summary ?? draft.change_summary,
  })
}

/** Deactivate a contract row. The parent definition is left untouched. */
export function deactivateContract(contractId) {
  const row = contractRepo.findById(contractId)
  if (!row) throw new NotFoundError('parser_contract', contractId)
  contractRepo.deactivate(contractId)
  return contractRepo.findById(contractId)
}

// ─── helpers ────────────────────────────────────────────────────────────────

function keyFor(contractKey) {
  return `parser-contract/${contractKey.toLowerCase()}`
}

function serialiseContent(input) {
  // Stable shape regardless of caller field ordering.
  return JSON.stringify({
    contract_key:      input.contract_key,
    title:             input.title,
    owner_domain:      input.owner_domain ?? null,
    marker_format:     input.marker_format ?? null,
    pattern:           input.pattern ?? null,
    schema:            input.schema ?? null,
    failure_protocol:  input.failure_protocol ?? null,
    side_effects:      input.side_effects ?? null,
    parsed_by:         input.parsed_by ?? null,
  }, null, 2)
}

function parseContent(body) {
  try { return body ? JSON.parse(body) : {} } catch { return {} }
}

function syncContractRow(definitionId, spec) {
  if (!spec.contract_key) {
    throw new ValidationError('published parser contract is missing contract_key')
  }
  const existing = contractRepo.findActiveByKey(spec.contract_key)
  const fields = {
    definition_id: definitionId,
    marker_format: spec.marker_format ?? null,
    pattern: spec.pattern ?? null,
    schema_json: spec.schema ? JSON.stringify(spec.schema) : null,
    failure_protocol_json: spec.failure_protocol ? JSON.stringify(spec.failure_protocol) : null,
    side_effects_json: spec.side_effects ? JSON.stringify(spec.side_effects) : null,
  }
  if (existing) {
    contractRepo.updateFields(existing.id, fields)
    return contractRepo.findById(existing.id)
  }
  const id = randomUUID()
  contractRepo.create({
    id,
    contract_key: spec.contract_key,
    active: 1,
    ...fields,
  })
  return contractRepo.findById(id)
}
