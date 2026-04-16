/**
 * @module dex/toolRegistry/os
 * OS definition tools — archive + publish (no revert yet; deferred per 08e §7.3).
 * Spec 04 §2.6.
 */
import * as osDefinitionService from '../../osDefinitionService.js'
import * as osPublishService from '../../osPublishService.js'

const REQ_ID = (i) => ({ ok: !!i?.id, errors: !i?.id ? ['id required'] : [] })

export const OS_TOOLS = [
  {
    name: 'archive_definition',
    capability_group: 'os',
    danger_zone: false, requires_approval_in: [], severity: 'warn',
    description: 'Archive an OS definition (playbook, prompt, validation, etc.)',
    validateInput: REQ_ID,
    captureBefore: (input) => osDefinitionService.getDefinition(input.id),
    dispatch: async (input) => osDefinitionService.archiveDefinition(input.id),
    captureAfter: (output) => output,
    compensating_action: () => ({ type: 'none', reason: 'unarchive_not_yet_implemented_see_spec_04_26' }),
  },
  {
    name: 'publish_definition_version',
    capability_group: 'os',
    danger_zone: true,
    requires_approval_in: ['supervised', 'autonomous', 'continuous'],
    severity: 'danger',
    description: 'Publish an OS definition version — writes to file + re-imports (Danger Zone)',
    validateInput: (input) => ({
      ok: !!input?.version_id,
      errors: !input?.version_id ? ['version_id required'] : [],
    }),
    captureBefore: () => null,
    dispatch: async (input) => osPublishService.publishVersion(input.version_id, input.opts || {}),
    captureAfter: (output) => output,
    // revert_definition is deferred — Stage 2.4 os_file_write backend returns
    // not_implemented until the importSingleFile refactor lands (08e §7.4).
    compensating_action: () => ({ type: 'none', reason: 'revert_definition_deferred_to_phase_b2' }),
  },
]
