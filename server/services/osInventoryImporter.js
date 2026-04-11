/**
 * @module osInventoryImporter
 * Phase 1 importer entry point. Orchestrates the seeding of the OS inventory
 * from the current repo state (filesystem playbooks + code-resident prompt,
 * validation, parser-contract, and scheduler systems). Idempotent — safe to
 * re-run; produces a per-category summary of created/updated/unchanged rows.
 *
 * Spec: docs/validation_playbooks_prompts_os/tasks/phase-1-foundations/02-build-inventory-importer.md
 */
import { importPlaybooks } from './osImportPlaybooks.js'
import { importPrompts } from './osImportPrompts.js'
import { importValidations } from './osImportValidations.js'
import { importContracts } from './osImportContracts.js'
import { importSchedulerSystems } from './osImportScheduler.js'
import { importAiPrompts } from './osImportAiPrompts.js'
import { importVerificationPrompts } from './osImportVerificationPrompts.js'
import { importCliReviewPrompts } from './osImportCliReviewPrompts.js'

/**
 * Run the full Phase 1 inventory import. Returns a structured result with a
 * per-category summary plus collected items for diagnostics.
 *
 * @param {object} [opts]
 * @param {string} [opts.playbookRoot] override path for playbook scanning (tests use this)
 * @param {string} [opts.repoRoot]    override repo root for source file reads
 *                                    (tests use a tempdir; production uses cwd)
 */
export function runInventoryImport(opts = {}) {
  const summary = {}
  const details = {}
  const repoRoot = opts.repoRoot

  const playbooks = importPlaybooks(opts.playbookRoot)
  Object.assign(summary, playbooks.summary)
  details.playbooks = playbooks.modules

  const prompts = importPrompts({ repoRoot })
  Object.assign(summary, prompts.summary)
  details.prompts = prompts.items

  const validations = importValidations({ repoRoot })
  Object.assign(summary, validations.summary)
  details.validations = validations.items

  const contracts = importContracts()
  Object.assign(summary, contracts.summary)
  details.parser_contracts = contracts.items

  const scheduler = importSchedulerSystems({ repoRoot })
  Object.assign(summary, scheduler.summary)
  details.scheduler_systems = scheduler.items

  const aiPrompts = importAiPrompts()
  Object.assign(summary, aiPrompts.summary)
  details.ai_prompts = aiPrompts.items

  const verificationPrompts = importVerificationPrompts()
  Object.assign(summary, verificationPrompts.summary)
  details.verification_prompts = verificationPrompts.items

  const cliReviewPrompts = importCliReviewPrompts()
  Object.assign(summary, cliReviewPrompts.summary)
  details.cli_review_prompts = cliReviewPrompts.items

  return { summary, details }
}
