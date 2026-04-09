/**
 * @module osInventoryQueryService
 * Read-only query service for the OS inventory. Powers the
 * `/api/os/inventory/*` and `/api/os/definitions/*` endpoints.
 *
 * Phase 1 of the Validation/Playbooks/Prompts OS — additive, read-only.
 * Spec: docs/validation_playbooks_prompts_os/tasks/phase-1-foundations/03-ship-readonly-inventory-apis.md
 */
import * as defRepo from '../repos/osDefinitionRepo.js'
import * as bindingRepo from '../repos/osBindingRepo.js'
import * as contractRepo from '../repos/osContractRepo.js'
import { formatWhereUsed } from './osWhereUsedFormatter.js'
import { NotFoundError } from '../utils/errors.js'

/** High-level summary: counts by definition_type and contract count. */
export function getInventorySummary() {
  const byType = defRepo.countByType()
  const counts = {
    playbook: 0, prompt: 0, validation: 0, parser_contract: 0, governance: 0,
  }
  for (const row of byType) counts[row.definition_type] = row.count

  const allBindings = bindingRepo.listAll()
  const allContracts = contractRepo.listAll({ active: true })

  return {
    counts: {
      definitions_total:
        counts.playbook + counts.prompt + counts.validation +
        counts.parser_contract + counts.governance,
      playbooks: counts.playbook,
      prompts: counts.prompt,
      validations: counts.validation,
      parser_contracts: counts.parser_contract,
      governance: counts.governance,
      bindings: allBindings.length,
      active_contracts: allContracts.length,
    },
  }
}

/**
 * List definitions with optional filters.
 * Supported filters: type, domain, status, search.
 */
export function listDefinitions(filters = {}) {
  const repoFilters = {}
  if (filters.type)   repoFilters.definition_type = filters.type
  if (filters.domain) repoFilters.owner_domain = filters.domain
  if (filters.status) repoFilters.status = filters.status
  if (filters.search) repoFilters.search = filters.search
  const rows = defRepo.listAll(repoFilters)
  return { definitions: rows.map(toDefinitionSummary) }
}

/** Definition detail: metadata + current published version + binding count. */
export function getDefinitionDetail(id) {
  const def = defRepo.findById(id)
  if (!def) throw new NotFoundError('definition', id)
  const currentVersion = def.current_version_id
    ? defRepo.findVersionById(def.current_version_id)
    : defRepo.findLatestVersion(def.id)
  return {
    definition: toDefinitionSummary(def),
    current_version: currentVersion ? toVersion(currentVersion) : null,
    usage: {
      binding_count: bindingRepo.countByDefinitionId(def.id),
    },
  }
}

/**
 * Bindings for a definition. Returns BOTH the raw binding rows (for the
 * existing edit form) AND a parallel `where_used` array of human-readable
 * sentences from the Phase 4 Piece A3 formatter so the UI can render
 * "Used by all engineering tasks" instead of jargon.
 */
export function listDefinitionBindings(id) {
  const def = defRepo.findById(id)
  if (!def) throw new NotFoundError('definition', id)
  const rows = bindingRepo.findByDefinitionId(def.id)
  return {
    bindings: rows.map(toBinding),
    where_used: formatWhereUsed(rows),
  }
}

/** Version history (newest first). */
export function listDefinitionVersions(id) {
  const def = defRepo.findById(id)
  if (!def) throw new NotFoundError('definition', id)
  return { versions: defRepo.findVersionsByDefinition(def.id).map(toVersion) }
}

/** All active parser contracts. */
export function listParserContracts() {
  const rows = contractRepo.listAll({ active: true })
  return { contracts: rows.map(toContract) }
}

// ─── shape mappers ──────────────────────────────────────────────────────────

function toDefinitionSummary(def) {
  return {
    id: def.id,
    type: def.definition_type,
    key: def.key,
    title: def.title,
    domain: def.owner_domain,
    status: def.status,
    current_version_id: def.current_version_id,
    created_at: def.created_at,
    updated_at: def.updated_at,
  }
}

function toVersion(v) {
  return {
    id: v.id,
    definition_id: v.definition_id,
    version_number: v.version_number,
    content_format: v.content_format,
    content_body: v.content_body,
    metadata: v.metadata_json ? safeParse(v.metadata_json) : null,
    change_summary: v.change_summary,
    created_by: v.created_by,
    created_at: v.created_at,
    published_at: v.published_at,
  }
}

function toBinding(b) {
  return {
    id: b.id,
    definition_id: b.definition_id,
    binding_type: b.binding_type,
    department_id: b.department_id,
    stage: b.stage,
    task_type: b.task_type,
    runtime_type: b.runtime_type,
    engine_type: b.engine_type,
    project_id: b.project_id,
    priority: b.priority,
    active: b.active === 1,
  }
}

function toContract(c) {
  return {
    id: c.id,
    definition_id: c.definition_id,
    contract_key: c.contract_key,
    marker_format: c.marker_format,
    pattern: c.pattern,
    schema: c.schema_json ? safeParse(c.schema_json) : null,
    failure_protocol: c.failure_protocol_json ? safeParse(c.failure_protocol_json) : null,
    side_effects: c.side_effects_json ? safeParse(c.side_effects_json) : null,
    active: c.active === 1,
  }
}

function safeParse(json) {
  try { return JSON.parse(json) } catch { return null }
}
