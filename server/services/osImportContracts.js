/**
 * @module osImportContracts
 * Seeds os_definitions + os_parser_contracts for the 11 parser/marker contracts
 * documented in docs/validation_playbooks_prompts_os/07-parser-marker-contracts.md.
 * These are the most fragile parts of the OS — every contract gets a definition
 * shell + a normalised parser_contracts row with marker_format, pattern, schema,
 * failure protocol, and side-effects metadata.
 */
import { upsertDefinition, upsertContract, tally } from './osImportUtils.js'

const PARSER_CONTRACTS = [
  {
    contract_key: 'TASK_COMPLETE',
    title: 'TASK_COMPLETE marker',
    owner_domain: 'engineering',
    marker_format: '<!--TASK_COMPLETE-->',
    pattern: '<!--TASK_COMPLETE-->',
    failure_protocol: {
      max_nudges: 2,
      timeout_ms: 1800000,
      stall_threshold_ms: 300000,
      nudge_check_interval_ms: 120000,
      nudge_prompt: 'Your previous response did not complete. Please continue and finish the task. Remember: write your deliverable to disk, then respond with a short summary ending with `<!--TASK_COMPLETE-->` on its own line.',
    },
    side_effects: {
      strips_marker: true,
      transitions_task: 'in_progress → validating',
    },
    parsed_by: 'server/services/taskRunnerService.js',
  },
  {
    contract_key: 'TASK_PLAN',
    title: 'TASK_PLAN marker',
    owner_domain: 'product',
    marker_format: '<!--TASK_PLAN ... TASK_PLAN-->',
    pattern: '<!--TASK_PLAN([\\s\\S]*?)TASK_PLAN-->',
    schema: {
      runtime_type: 'static|service|node|python|none',
      recommended_engine: 'openclaw|claude-code|cursor',
      services: [{ name: '', directory: '', startCommand: '' }],
      tasks: [{ title: '', type: '', department_id: '', stage: '', priority: '', description: '' }],
      skipped_stages: { design: false, build: false, test: false, launch: false },
    },
    side_effects: {
      creates_tasks: true,
      configures_services: true,
      allocates_ports: true,
      stores_runtime_config: true,
    },
    parsed_by: 'server/services/planService.js#parseTaskPlan',
  },
  {
    contract_key: 'PROJECT_META',
    title: 'PROJECT_META marker',
    owner_domain: 'engineering',
    marker_format: '<!--PROJECT_META ... PROJECT_META-->',
    pattern: '<!--PROJECT_META([\\s\\S]*?)PROJECT_META-->',
    schema: {
      tech_stack: ['react', 'node'],
      runtime_type: 'static|service',
      description: '',
      entry_points: [],
      test_command: '',
    },
    side_effects: { updates_project: true },
    parsed_by: 'server/services/planService.js#parseProjectMeta',
  },
  {
    contract_key: 'BUG_FIXES',
    title: 'BUG_FIXES marker',
    owner_domain: 'qa',
    marker_format: '<!--BUG_FIXES ... BUG_FIXES-->',
    pattern: '<!--BUG_FIXES([\\s\\S]*?)BUG_FIXES-->',
    schema: [{
      title: 'Fix: ...',
      department_id: 'engineering',
      priority: 'high|medium|low|critical',
      description: '',
    }],
    side_effects: {
      creates_bug_tasks: true,
      governed_by_setting: 'qa_bug_routing',
    },
    parsed_by: 'server/services/qaBugRoutingService.js',
  },
  {
    contract_key: 'QA_RECOMMENDATION',
    title: 'QA Recommendation marker',
    owner_domain: 'qa',
    marker_format: 'Recommendation: Ship ✅ / Fix Required 🟡 / Block 🔴',
    pattern: 'Recommendation:\\s*(Ship ✅|Fix Required 🟡|Block 🔴)',
    side_effects: { determines_gate_readiness: true },
    parsed_by: 'server/services/qaBugRoutingService.js',
  },
  {
    contract_key: 'CANVAS_EXTRACT',
    title: 'Ideas Lab canvas:extract',
    owner_domain: 'discovery',
    marker_format: '<!--canvas:extract\nsection: <section>\naction: add|update|remove\ncontent: <text>\n... -->',
    pattern: '<!--canvas:extract\\s*\\n([\\s\\S]*?)-->',
    schema: {
      section: 'name|description|problem|users|features|design|tech|scale|monetisation|competitive|constraints|risks|metrics|decisions|questions',
      action: 'add|update|remove',
      id: '4-char prefix from canvas state (for update/remove)',
      match: 'opening text of existing item (fallback for update/remove)',
      content: '',
      priority: 'must|should|could',
      severity: 'high|medium|low',
      blocking: 'true|false',
      rationale: '',
      source: '',
    },
    side_effects: { writes_to: 'canvas_items' },
    parsed_by: 'server/services/canvasExtractor.js#parseCanvasExtractions',
  },
  {
    contract_key: 'PS_EXTRACT',
    title: 'Project Chat ps:extract',
    owner_domain: 'project_chat',
    marker_format: '<!--ps:extract\nsection: <section>\naction: add|update|remove\ncontent: <JSON or text>\n-->',
    pattern: '<!--ps:extract\\s*\\n([\\s\\S]*?)-->',
    schema: {
      section: 'proposed_tasks|task_changes|removals|brief_changes|decisions|questions',
      action: 'add|update|remove',
      content: '',
    },
    side_effects: {
      writes_to: 'project_chat_canvas',
      applied_via: 'canvasApplyService.js',
    },
    parsed_by: 'server/services/projectChatExtractor.js#parseProjectChatExtractions',
  },
  {
    contract_key: 'AC_PARSING',
    title: 'Acceptance criteria parsing',
    owner_domain: 'system',
    marker_format: '**Acceptance criteria:** followed by bullet points',
    pattern: '\\*\\*Acceptance criteria:\\*\\*([\\s\\S]*?)(?=\\n\\*\\*[A-Z]|$)',
    side_effects: { enables_structured_validation: true },
    parsed_by: 'server/services/validationService.js#parseAcceptanceCriteria',
  },
  {
    contract_key: 'FILE_PATH_EXTRACT',
    title: 'File path extraction from agent output',
    owner_domain: 'system',
    marker_format: 'free-text file paths in agent response',
    side_effects: { writes_to: 'task_deliverables.files_json' },
    parsed_by: 'server/services/orchestratorService.js#createDeliverable',
  },
  {
    contract_key: 'MANUAL_WORK_PARSING',
    title: 'Manual work detection',
    owner_domain: 'system',
    marker_format: '.ps-manual-work.md + git commit prefix detection',
    side_effects: { creates_retroactive_tasks: true },
    parsed_by: 'server/services/manualWorkService.js + pipelineExecutor.js',
  },
  {
    contract_key: 'PROJECT_CHAT_STRUCTURED_SCHEMA',
    title: 'Project chat structured response schema',
    owner_domain: 'project_chat',
    marker_format: 'JSON object matching projectChatSchema.json',
    schema: {
      reply: 'conversational response',
      operations: [{
        op: 'add_task|remove_task|edit_task|reorder|add_decision|add_question|brief_change',
      }],
    },
    side_effects: { dispatches_operations: true },
    parsed_by: 'server/services/projectChatService.js (uses projectChatSchema.json)',
  },
]

export function importContracts() {
  const summary = {}
  const items = []

  for (const spec of PARSER_CONTRACTS) {
    const definitionKey = `parser-contract/${spec.contract_key.toLowerCase()}`
    const metadata = {
      contract_key: spec.contract_key,
      parsed_by: spec.parsed_by,
      marker_format: spec.marker_format,
    }
    const { definition, action } = upsertDefinition({
      key: definitionKey,
      definition_type: 'parser_contract',
      title: spec.title,
      owner_domain: spec.owner_domain,
      content_body: JSON.stringify(spec, null, 2),
      content_format: 'json',
      metadata,
      status: 'published',
    })
    tally(summary, 'parser_contracts_definitions', action)

    const contractResult = upsertContract(definition.id, {
      contract_key: spec.contract_key,
      marker_format: spec.marker_format,
      pattern: spec.pattern,
      schema_json: spec.schema,
      failure_protocol_json: spec.failure_protocol,
      side_effects_json: spec.side_effects,
    })
    tally(summary, 'parser_contracts', contractResult.action)
    items.push({ contract_key: spec.contract_key, action })
  }

  return { summary, items }
}

export const _PARSER_CONTRACTS = PARSER_CONTRACTS
