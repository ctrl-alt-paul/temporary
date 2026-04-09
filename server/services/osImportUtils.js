/**
 * @module osImportUtils
 * Shared idempotent upsert helpers for the OS inventory importer.
 * Used by osImportPlaybooks/Prompts/Validations/Contracts/Scheduler/Bindings.
 */
import { randomUUID } from 'node:crypto'
import * as defRepo from '../repos/osDefinitionRepo.js'
import * as bindingRepo from '../repos/osBindingRepo.js'
import * as contractRepo from '../repos/osContractRepo.js'

/**
 * Upsert a managed definition by key. Returns `{ definition, action }` where
 * action is 'created' | 'updated' | 'unchanged'. Always ensures the definition
 * has at least one version row; appends a new version when content changes.
 *
 * @param {object} args
 * @param {string} args.key
 * @param {string} args.definition_type
 * @param {string} args.title
 * @param {string} args.owner_domain
 * @param {string} args.content_body
 * @param {'markdown'|'json'|'text'} args.content_format
 * @param {object} [args.metadata]
 * @param {'draft'|'published'|'archived'} [args.status='published']
 */
export function upsertDefinition(args) {
  const {
    key, definition_type, title, owner_domain,
    content_body, content_format,
    metadata = null, status = 'published',
  } = args

  const existing = defRepo.findByKey(key)

  if (!existing) {
    const definitionId = randomUUID()
    defRepo.create({
      id: definitionId,
      definition_type,
      key,
      title,
      owner_domain,
      status,
    })
    const versionId = createInitialVersion(definitionId, content_body, content_format, metadata)
    defRepo.setCurrentVersion(definitionId, versionId)
    return { definition: defRepo.findById(definitionId), action: 'created' }
  }

  // Existing — check if content changed; append a new version if so.
  const latest = defRepo.findLatestVersion(existing.id)
  const sameContent = latest && latest.content_body === content_body
    && (latest.metadata_json || null) === (metadata ? JSON.stringify(metadata) : null)

  if (sameContent) {
    if (existing.title !== title || existing.owner_domain !== owner_domain) {
      defRepo.updateFields(existing.id, { title, owner_domain })
      return { definition: defRepo.findById(existing.id), action: 'updated' }
    }
    return { definition: existing, action: 'unchanged' }
  }

  const versionId = randomUUID()
  defRepo.createVersion({
    id: versionId,
    definition_id: existing.id,
    version_number: defRepo.nextVersionNumber(existing.id),
    content_format,
    content_body,
    metadata_json: metadata ? JSON.stringify(metadata) : null,
    change_summary: 'importer: content drift detected',
    created_by: 'osInventoryImporter',
    published_at: status === 'published' ? new Date().toISOString() : null,
  })
  defRepo.setCurrentVersion(existing.id, versionId)
  if (existing.title !== title || existing.owner_domain !== owner_domain) {
    defRepo.updateFields(existing.id, { title, owner_domain })
  }
  return { definition: defRepo.findById(existing.id), action: 'updated' }
}

function createInitialVersion(definitionId, content_body, content_format, metadata) {
  const versionId = randomUUID()
  defRepo.createVersion({
    id: versionId,
    definition_id: definitionId,
    version_number: 1,
    content_format,
    content_body,
    metadata_json: metadata ? JSON.stringify(metadata) : null,
    change_summary: 'importer: initial seed',
    created_by: 'osInventoryImporter',
    published_at: new Date().toISOString(),
  })
  return versionId
}

/**
 * Upsert an `os_bindings` row by (definition_id + scope tuple). Idempotent —
 * does not duplicate identical bindings on re-run.
 */
export function upsertBinding(definitionId, binding) {
  const scope = {
    binding_type: binding.binding_type,
    department_id: binding.department_id ?? null,
    stage: binding.stage ?? null,
    task_type: binding.task_type ?? null,
    runtime_type: binding.runtime_type ?? null,
    engine_type: binding.engine_type ?? null,
    project_id: binding.project_id ?? null,
  }
  const existing = bindingRepo.findByDefinitionId(definitionId).find(b =>
    b.binding_type === scope.binding_type &&
    b.department_id === scope.department_id &&
    b.stage === scope.stage &&
    b.task_type === scope.task_type &&
    b.runtime_type === scope.runtime_type &&
    b.engine_type === scope.engine_type &&
    b.project_id === scope.project_id
  )
  if (existing) return { binding: existing, action: 'unchanged' }

  const id = randomUUID()
  bindingRepo.create({
    id,
    definition_id: definitionId,
    ...scope,
    priority: binding.priority ?? 0,
    active: 1,
  })
  return { binding: bindingRepo.findById(id), action: 'created' }
}

/**
 * Upsert an active parser contract by contract_key. If a contract with the
 * same key exists and is active, update its metadata fields. Otherwise create.
 */
export function upsertContract(definitionId, contract) {
  const existing = contractRepo.findActiveByKey(contract.contract_key)
  if (existing) {
    contractRepo.updateFields(existing.id, {
      definition_id: definitionId,
      marker_format: contract.marker_format ?? null,
      pattern: contract.pattern ?? null,
      schema_json: contract.schema_json ? JSON.stringify(contract.schema_json) : null,
      failure_protocol_json: contract.failure_protocol_json ? JSON.stringify(contract.failure_protocol_json) : null,
      side_effects_json: contract.side_effects_json ? JSON.stringify(contract.side_effects_json) : null,
    })
    return { contract: contractRepo.findById(existing.id), action: 'updated' }
  }
  const id = randomUUID()
  contractRepo.create({
    id,
    definition_id: definitionId,
    contract_key: contract.contract_key,
    marker_format: contract.marker_format ?? null,
    pattern: contract.pattern ?? null,
    schema_json: contract.schema_json ? JSON.stringify(contract.schema_json) : null,
    failure_protocol_json: contract.failure_protocol_json ? JSON.stringify(contract.failure_protocol_json) : null,
    side_effects_json: contract.side_effects_json ? JSON.stringify(contract.side_effects_json) : null,
    active: 1,
  })
  return { contract: contractRepo.findById(id), action: 'created' }
}

/** Helper: classify an upsert action into the importer summary counters. */
export function tally(summary, key, action) {
  if (!summary[key]) summary[key] = { created: 0, updated: 0, unchanged: 0 }
  summary[key][action] = (summary[key][action] ?? 0) + 1
}
