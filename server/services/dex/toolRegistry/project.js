/**
 * @module dex/toolRegistry/project
 * Project-level tools: settings, engine, archive, create-from-brief. Spec 04 §2.3.
 */
import * as projectService from '../../projectService.js'
import * as stageSettingsService from '../../stageSettingsService.js'
import * as qaBugRoutingService from '../../qaBugRoutingService.js'

const REQ_ID = (i) => ({ ok: !!i?.id, errors: !i?.id ? ['id required'] : [] })

const snapProject = (p) => p ? {
  id: p.id, name: p.name, stage: p.stage, status: p.status,
  build_engine: p.build_engine, default_model: p.default_model,
  dex_autonomy_mode: p.dex_autonomy_mode,
} : null

export const PROJECT_TOOLS = [
  {
    name: 'create_project_from_brief',
    capability_group: 'project',
    danger_zone: true,
    requires_approval_in: ['supervised', 'autonomous', 'continuous'],
    severity: 'warn',
    description: 'Create a new project from an approved brief (Danger Zone — requires approval)',
    validateInput: (input) => ({
      ok: !!input?.brief_id,
      errors: !input?.brief_id ? ['brief_id required'] : [],
    }),
    captureBefore: () => null,
    dispatch: async (input) => projectService.createProjectFromBrief(input.brief_id),
    captureAfter: (output) => snapProject(output),
    compensating_action: (_i, output) => output?.id
      ? { type: 'invoke_tool', tool: 'archive_project', input: { id: output.id } }
      : { type: 'none', reason: 'create_failed' },
  },
  {
    name: 'scaffold_project',
    capability_group: 'project',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Scaffold/repair a project — creates missing directory, brief doc, and spec task. Use when a project has been sent back to spec or is missing its working directory.',
    validateInput: (input) => ({
      ok: !!input?.project_id,
      errors: !input?.project_id ? ['project_id required'] : [],
    }),
    captureBefore: (input) => snapProject(projectService.getProject(input.project_id)),
    dispatch: async (input) => projectService.scaffoldProject(input.project_id),
    captureAfter: (output) => ({ scaffolded: output?.scaffolded, project: snapProject(output?.project) }),
    compensating_action: () => ({ type: 'none', reason: 'scaffold_is_additive_only' }),
  },
  {
    name: 'update_project',
    capability_group: 'project',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Patch project fields (name, description, tech_stack, ports, etc.)',
    validateInput: REQ_ID,
    captureBefore: (input) => snapProject(projectService.getProject(input.id)),
    dispatch: async (input) => { const { id, ...patch } = input; return projectService.updateProject(id, patch) },
    captureAfter: (output) => snapProject(output),
    compensating_action: (input, _o, before) => before
      ? { type: 'invoke_tool', tool: 'update_project', input: { id: input.id, ...before } }
      : { type: 'none', reason: 'no_before_snapshot' },
  },
  {
    name: 'set_stage_settings',
    capability_group: 'project',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Set per-stage engine/model/approval_mode for a project',
    validateInput: (input) => ({
      ok: !!input?.project_id,
      errors: !input?.project_id ? ['project_id required'] : [],
    }),
    captureBefore: (input) => stageSettingsService.getStageSettings(input.project_id),
    dispatch: async (input) => stageSettingsService.updateStageSettings(input.project_id, input.settings || {}),
    captureAfter: (output) => output,
    compensating_action: (input, _o, before) => before
      ? { type: 'invoke_tool', tool: 'set_stage_settings', input: { project_id: input.project_id, settings: before } }
      : { type: 'none', reason: 'no_before_snapshot' },
  },
  {
    name: 'set_build_engine',
    capability_group: 'project',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Set the default build engine/model for a project',
    validateInput: (input) => ({
      ok: !!input?.project_id && !!input?.engine,
      errors: [!input?.project_id && 'project_id required', !input?.engine && 'engine required'].filter(Boolean),
    }),
    captureBefore: (input) => projectService.getBuildEngine(input.project_id),
    dispatch: async (input) => projectService.setBuildEngine(input.project_id, { engine: input.engine, default_model: input.default_model }),
    captureAfter: (output) => output,
    compensating_action: (input, _o, before) => before
      ? { type: 'invoke_tool', tool: 'set_build_engine', input: { project_id: input.project_id, ...before } }
      : { type: 'none', reason: 'no_before_snapshot' },
  },
  {
    name: 'set_qa_routing',
    capability_group: 'project',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Set QA bug routing mode for a project',
    validateInput: (input) => ({
      ok: !!input?.project_id && !!input?.routing,
      errors: [!input?.project_id && 'project_id required', !input?.routing && 'routing required'].filter(Boolean),
    }),
    captureBefore: (input) => qaBugRoutingService.getQaBugRouting(input.project_id),
    dispatch: async (input) => qaBugRoutingService.setQaBugRouting(input.project_id, input.routing),
    captureAfter: (output) => output,
    compensating_action: (input, _o, before) => before
      ? { type: 'invoke_tool', tool: 'set_qa_routing', input: { project_id: input.project_id, routing: before } }
      : { type: 'none', reason: 'no_before_snapshot' },
  },
  {
    name: 'set_autonomy_mode',
    capability_group: 'project',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Set a project\'s Dex autonomy mode (manual|supervised|autonomous|continuous). Used for "pause only this project" (set to manual) or "resume this project" (set to supervised/autonomous).',
    validateInput: (input) => {
      const errors = []
      if (!input?.project_id) errors.push('project_id required')
      if (!['manual', 'supervised', 'autonomous', 'continuous'].includes(input?.mode)) errors.push('mode must be manual|supervised|autonomous|continuous')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: (input) => {
      const p = projectService.getProject(input.project_id)
      return p ? { project_id: p.id, mode: p.dex_autonomy_mode } : null
    },
    dispatch: async (input) => {
      const { getDb } = await import('../../../db/sqlite.js')
      getDb().prepare('UPDATE projects SET dex_autonomy_mode = ? WHERE id = ?').run(input.mode, input.project_id)
      return { project_id: input.project_id, mode: input.mode }
    },
    captureAfter: (output) => output,
    compensating_action: (input, _o, before) => before
      ? { type: 'invoke_tool', tool: 'set_autonomy_mode', input: { project_id: input.project_id, mode: before.mode } }
      : { type: 'none', reason: 'no_before_snapshot' },
  },
  {
    name: 'archive_project',
    capability_group: 'project',
    danger_zone: false, requires_approval_in: [], severity: 'warn',
    description: 'Archive a project (reversible via unarchive_project)',
    validateInput: REQ_ID,
    captureBefore: (input) => snapProject(projectService.getProject(input.id)),
    dispatch: async (input) => projectService.archiveProject(input.id),
    captureAfter: (output) => output,
    compensating_action: (input) => ({ type: 'invoke_tool', tool: 'unarchive_project', input: { id: input.id } }),
  },
  {
    name: 'unarchive_project',
    capability_group: 'project',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Unarchive a project',
    validateInput: REQ_ID,
    captureBefore: (input) => snapProject(projectService.getProject(input.id)),
    dispatch: async (input) => projectService.unarchiveProject(input.id),
    captureAfter: (output) => output,
    compensating_action: (input) => ({ type: 'invoke_tool', tool: 'archive_project', input: { id: input.id } }),
  },
]
