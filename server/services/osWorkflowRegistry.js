/**
 * @module osWorkflowRegistry
 * Hardcoded registry of workflows — the user-facing groupings of related
 * OS definitions. A workflow is a collection of playbooks/prompts/validations/
 * parser_contracts/governance definitions that together describe a single
 * runtime path or operational concern.
 *
 * The Phase 4.1 first-cut UI showed 58 individual definition cards, which
 * was overwhelming and forced the CEO to mentally reconstruct relationships
 * (which playbook goes with which prompt goes with which validation?).
 * After Piece B1 the library shows ~27 workflow cards — each one already
 * groups its constituent definitions, so the relationships are visible
 * without clicking.
 *
 * Three categories:
 *   - task         — one workflow per (department × task_type) tuple. Members
 *                    are the task-type playbook + the department's shared
 *                    common module + runtime-conditional testing modules
 *                    + the department's task prompt + cross-cutting validations
 *                    + cross-cutting parser contracts.
 *   - operational  — cross-cutting workflows that don't follow the task pattern
 *                    (project chat, ideas lab, market validation, gates,
 *                    QA bug routing, etc.). Members are explicitly listed.
 *   - meta         — system-level groupings (governance/scheduling, the OS's
 *                    own AI review prompts). Collapsed by default in the UI.
 *
 * The query service (osWorkflowQueryService) expands a registry entry into
 * a full member list at request time by looking up definitions by key.
 * Missing definitions become "missing" placeholders so the workflow stays
 * visible even on a partially-seeded DB.
 *
 * Phase 4 hardening Piece B1.
 */

// ─── department defaults ──────────────────────────────────────────────────
//
// Per-department definitions that are shared across every task workflow in
// that department. The query service folds these into each task workflow's
// member list automatically.

export const DEPARTMENT_DEFAULTS = {
  engineering: {
    common_playbook: 'engineering/common',
    // OC gateway prompt vs CLI engine prompt — only one is used per run
    task_prompt: 'task-prompt/engineering',   // alt: OC gateway path
    cli_prompt: 'task-prompt/cli',            // alt: CLI engine path (Claude Code / Codex / Cursor)
    // Runtime testing module — one is selected based on project.runtime_type
    runtime_modules: {
      static: 'engineering/testing-static',   // alt: static/frontend projects
      service: 'engineering/testing-service',  // alt: service/node/python projects
    },
  },
  product: {
    common_playbook: 'product/common',
    task_prompt: 'task-prompt/standard',      // alt: OC gateway path
    cli_prompt: 'task-prompt/cli',            // alt: CLI engine path
  },
  design: {
    common_playbook: 'design/common',
    task_prompt: 'task-prompt/standard',      // alt: OC gateway path
    cli_prompt: 'task-prompt/cli',            // alt: CLI engine path
  },
  qa: {
    common_playbook: 'qa/common',
    task_prompt: 'task-prompt/standard',      // alt: OC gateway path
    cli_prompt: 'task-prompt/cli',            // alt: CLI engine path
  },
  ops: {
    common_playbook: 'ops/common',
    task_prompt: 'task-prompt/standard',      // alt: OC gateway path
    cli_prompt: 'task-prompt/cli',            // alt: CLI engine path
  },
  marketing: {
    common_playbook: 'marketing/common',
    task_prompt: 'task-prompt/standard',      // alt: OC gateway path
    cli_prompt: 'task-prompt/cli',            // alt: CLI engine path
  },
}

// ─── cross-cutting defaults ───────────────────────────────────────────────
//
// Validations + parser contracts applied to ALL task workflows. These are
// folded into each task workflow's member list so the CEO sees the complete
// picture for any given task type.

export const TASK_CROSS_CUTTING_VALIDATIONS = [
  'validation/task-completion',
  'validation/nudge-and-timeout',
]

export const TASK_CROSS_CUTTING_CONTRACTS = [
  'TASK_COMPLETE',
  'FILE_PATH_EXTRACT',
  'AC_PARSING',
]

// ─── task workflows (one per department × task_type) ──────────────────────

export const TASK_WORKFLOWS = [
  // Engineering
  {
    id: 'engineering-feature',
    department: 'engineering',
    task_type: 'feature',
    emoji: '⚙️',
    title: 'Engineering · Feature tasks',
    description: 'How an engineering feature task runs end to end',
    primary_playbook: 'engineering/feature',
    execution_flow:
      '1. assemblePlaybook merges common.md + feature.md + testing-{static|service}.md based on runtime_type. ' +
      '2. taskPromptBuilder constructs prompt (buildEngineeringPrompt for OC, buildCliTaskPrompt for CLI — only one path runs). ' +
      '3. taskRunner dispatches to OC gateway (task-prompt/engineering) or CLI engine (task-prompt/cli) per stageSettings. ' +
      '4. Agent writes code, then signals TASK_COMPLETE (OC) or exits 0 (CLI). ' +
      '5. processEngineeringCompletion → validationService runs: files_changed, tests_written (feature only), tests_pass, app_runs, architecture_doc_updated, acceptance_criteria (advisory). ' +
      '6. On pass → git commit → pending_review (auto-approved to done if configured); on fail → feedback loop up to MAX_VALIDATION_ATTEMPTS; on max fail → blocked.',
  },
  {
    id: 'engineering-integration',
    department: 'engineering',
    task_type: 'integration',
    emoji: '🔗',
    title: 'Engineering · Integration tasks',
    description: 'Final build/test integration check before deployment',
    primary_playbook: 'engineering/integration',
    execution_flow:
      '1. assemblePlaybook merges common.md + integration.md + testing-{static|service}.md. ' +
      '2. Prompt built via buildEngineeringPrompt (OC) or buildCliTaskPrompt (CLI). ' +
      '3. Dispatched to OC gateway or CLI engine. ' +
      '4. validationService runs all checks; architecture_doc update is required. ' +
      '5. On pass → done.',
  },
  {
    id: 'engineering-launch',
    department: 'engineering',
    task_type: 'launch',
    emoji: '🚀',
    title: 'Engineering · Launch tasks',
    description: 'Deployment + release checklist',
    primary_playbook: 'engineering/launch',
    execution_flow:
      '1. assemblePlaybook merges common.md + launch.md + testing-{static|service}.md. ' +
      '2. Prompt built and dispatched to OC gateway or CLI engine. ' +
      '3. validationService runs standard checks. ' +
      '4. On pass → done.',
  },
  {
    id: 'engineering-scaffolding',
    department: 'engineering',
    task_type: 'scaffolding',
    emoji: '🏗️',
    title: 'Engineering · Scaffolding tasks',
    description: 'Initial project skeleton setup',
    primary_playbook: 'engineering/scaffolding',
    execution_flow:
      '1. assemblePlaybook merges common.md + scaffolding.md + testing-{static|service}.md. ' +
      '2. buildEngineeringPrompt creates project directory if missing (createProjectDirectory). ' +
      '3. Dispatched to OC gateway or CLI engine. ' +
      '4. validationService checks files_changed + architecture_doc exists (must create CURRENT.md). ' +
      '5. On pass → done.',
  },
  {
    id: 'engineering-assessment',
    department: 'engineering',
    task_type: 'assessment',
    emoji: '🔬',
    title: 'Engineering · Assessment tasks',
    description: 'Project assessment producing PROJECT_META + tech recommendations',
    primary_playbook: 'engineering/assessment',
    execution_flow:
      '1. assemblePlaybook merges common.md + assessment.md (no testing module — assessment does not produce code). ' +
      '2. Prompt built and dispatched. ' +
      '3. Agent produces PROJECT_META marker in response; planService.applyProjectMeta updates project fields. ' +
      '4. validationService runs standard checks (minus tests_written). ' +
      '5. On pass → done.',
  },
  {
    id: 'engineering-readme',
    department: 'engineering',
    task_type: 'readme',
    emoji: '📝',
    title: 'Engineering · README tasks',
    description: 'README + docs writing for an engineering project',
    primary_playbook: 'engineering/readme',
    execution_flow:
      '1. assemblePlaybook merges common.md + readme.md (no testing module — readme does not produce code). ' +
      '2. Prompt built and dispatched. ' +
      '3. validationService runs standard checks (minus tests_written). ' +
      '4. On pass → done.',
  },
  // Product
  {
    id: 'product-spec',
    department: 'product',
    task_type: 'spec',
    emoji: '📋',
    title: 'Product · Spec tasks',
    description: 'Feature spec authoring (produces TASK_PLAN)',
    primary_playbook: 'product/spec',
    execution_flow:
      '1. assemblePlaybook merges common.md + spec.md + task-sizing.md. ' +
      '2. buildStandardPrompt constructs prompt (OC) or buildCliTaskPrompt (CLI). ' +
      '3. Agent writes spec to docs/spec.md on disk including TASK_PLAN marker. ' +
      '4. validateDeliverable checks task_plan_present + task_plan_valid (JSON structure). ' +
      '5. planService.createTasksFromPlan parses TASK_PLAN to create downstream tasks. ' +
      '6. On pass → done.',
  },
  {
    id: 'product-task-sizing',
    department: 'product',
    task_type: 'task-sizing',
    emoji: '📏',
    title: 'Product · Task-sizing tasks',
    description: 'Estimating + decomposing tasks',
    primary_playbook: 'product/task-sizing',
    execution_flow:
      '1. assemblePlaybook merges common.md + spec.md + task-sizing.md. ' +
      '2. Prompt built and dispatched. ' +
      '3. validateDeliverable runs completion_marker + acceptance_criteria checks. ' +
      '4. On pass → done.',
  },
  // Design
  {
    id: 'design-visual-system',
    department: 'design',
    task_type: 'visual-system',
    emoji: '🎨',
    title: 'Design · Visual system tasks',
    description: 'Visual identity, design tokens, component vocabulary',
    primary_playbook: 'design/visual-system',
    execution_flow:
      '1. assemblePlaybook merges common.md + visual-system.md. ' +
      '2. buildStandardPrompt constructs prompt (OC) or buildCliTaskPrompt (CLI). ' +
      '3. Agent writes design files to docs/design/. ' +
      '4. validateDeliverable checks design_files exist in docs/design/. ' +
      '5. On pass → done.',
  },
  {
    id: 'design-wireframe',
    department: 'design',
    task_type: 'wireframe',
    emoji: '📐',
    title: 'Design · Wireframe tasks',
    description: 'Wireframes + interaction maps',
    primary_playbook: 'design/wireframe',
    execution_flow:
      '1. assemblePlaybook merges common.md + wireframe.md. ' +
      '2. buildStandardPrompt detects wireframe from task_type or title. ' +
      '3. Agent writes HTML wireframes to docs/design/wireframes/. ' +
      '4. validateDeliverable checks wireframe_files (index.html required, min 500 bytes). ' +
      '5. On pass → done.',
  },
  // QA
  {
    id: 'qa-test-report',
    department: 'qa',
    task_type: 'test-report',
    emoji: '🧪',
    title: 'QA · Test report tasks',
    description: 'QA pass producing BUG_FIXES + Recommendation marker',
    primary_playbook: 'qa/test-report',
    execution_flow:
      '1. assemblePlaybook merges common.md + test-report.md. ' +
      '2. buildStandardPrompt injects testing instructions (service names, ports, preview URLs) + QA round context. ' +
      '3. Agent writes test report to docs/qa/. ' +
      '4. validateDeliverable checks qa_report exists. ' +
      '5. processQaCompletion parses BUG_FIXES + QA_RECOMMENDATION markers → routes bugs back to engineering. ' +
      '6. On pass → done.',
  },
  // Ops
  {
    id: 'ops-deploy',
    department: 'ops',
    task_type: 'deploy',
    emoji: '🚀',
    title: 'Ops · Deploy tasks',
    description: 'Production deployment + service config',
    primary_playbook: 'ops/deploy',
    execution_flow:
      '1. assemblePlaybook merges common.md + deploy.md. ' +
      '2. buildStandardPrompt injects testing instructions (service names, ports). ' +
      '3. Agent performs deployment, writes report to docs/ops/. ' +
      '4. validateDeliverable checks published_url (here.now URL required) + ops_report exists. ' +
      '5. On pass → done.',
  },
  // Marketing
  {
    id: 'marketing-launch-copy',
    department: 'marketing',
    task_type: 'launch-copy',
    emoji: '📣',
    title: 'Marketing · Launch copy tasks',
    description: 'Launch announcement copy + assets',
    primary_playbook: 'marketing/launch-copy',
    execution_flow:
      '1. assemblePlaybook merges common.md + launch-copy.md. ' +
      '2. buildStandardPrompt constructs prompt (OC) or buildCliTaskPrompt (CLI). ' +
      '3. validateDeliverable runs completion_marker + acceptance_criteria checks. ' +
      '4. On pass → done.',
  },
]

// ─── operational workflows ────────────────────────────────────────────────
//
// Cross-cutting operational concerns. Members are explicit, no department/
// task_type derivation.

export const OPERATIONAL_WORKFLOWS = [
  {
    id: 'project-chat',
    title: 'Project Chat',
    emoji: '💬',
    description: 'Dex chat sessions inside a project — task management, canvas extraction, structured response mode',
    members: ['project-chat/system-prompt'],
    contracts: ['PS_EXTRACT', 'PROJECT_CHAT_STRUCTURED_SCHEMA'],
    execution_flow:
      'Runs on every Dex chat message inside a project context. ' +
      'projectChatPromptBuilder assembles system prompt → gateway streaming session. ' +
      'PS_EXTRACT parses canvas blocks; PROJECT_CHAT_STRUCTURED_SCHEMA validates structured responses.',
  },
  {
    id: 'ideas-lab',
    title: 'Ideas Lab',
    emoji: '💡',
    description: 'Idea exploration sessions with canvas extraction',
    members: ['ideas-lab/system-prompt'],
    contracts: ['CANVAS_EXTRACT'],
    execution_flow:
      'Runs on Dex chat messages in Ideas Lab mode. ' +
      'ideasLabPromptBuilder assembles system prompt → gateway streaming session. ' +
      'CANVAS_EXTRACT parses structured idea canvases from responses.',
  },
  {
    id: 'market-validation',
    title: 'Market Validation',
    emoji: '🔍',
    description: 'Multi-pass market validation for proposals/ideas/projects',
    members: [
      'market-validation/preamble',
      'market-validation/challenge',
      'validation/section-schemas',
      'validation/market-validation',
    ],
    execution_flow:
      'Triggered when a proposal/idea/project requests market validation. ' +
      '1. preamble prompt sets context. 2. challenge prompt runs adversarial analysis. ' +
      '3. section-schemas validate structured output. 4. market-validation scores the result.',
  },
  {
    id: 'discovery-scan',
    title: 'Discovery Scan',
    emoji: '🔎',
    description: 'Scheduled discovery scans for new opportunities',
    members: ['discovery/scan-prompts', 'scheduler/scan-scheduler'],
    execution_flow:
      'scan-scheduler triggers on a cron schedule. ' +
      'scan-prompts defines the LLM prompt for opportunity discovery. ' +
      'Results are stored as new proposals/ideas.',
  },
  {
    id: 'dex-review',
    title: 'Dex Review',
    emoji: '👁️',
    description: 'Project quality + cost review',
    members: ['review/dex-review', 'validation/dex-review'],
    execution_flow:
      'Triggered manually or on stage gate. ' +
      'dexReviewService builds review prompt → gateway call. ' +
      'validation/dex-review checks the review output for required sections.',
  },
  {
    id: 'task-runner-completion',
    title: 'Task Completion Enforcement',
    emoji: '✅',
    description: 'Detects task completion, nudges agents, enforces timeouts',
    members: ['task-runner/nudge'],
    contracts: ['TASK_COMPLETE'],
    execution_flow:
      'Runs continuously during task execution. ' +
      'taskRunnerService polls for TASK_COMPLETE marker every 2 min (stall detection). ' +
      'After STALL_THRESHOLD_MS without progress → sends NUDGE_PROMPT (up to MAX_NUDGES=2). ' +
      'After TASK_TIMEOUT_MS → hard abort.',
  },
  {
    id: 'spec-task-creation',
    title: 'Spec → Task Creation',
    emoji: '📦',
    description: 'Parses TASK_PLAN markers in spec deliverables to create downstream tasks',
    contracts: ['TASK_PLAN', 'PROJECT_META'],
    execution_flow:
      'Runs after a product-spec task completes. ' +
      'planService.parseTaskPlan extracts TASK_PLAN JSON from spec deliverable. ' +
      'planService.createTasksFromPlan creates downstream tasks with correct stages/departments. ' +
      'PROJECT_META updates project-level fields (tech_stack, runtime_type, etc.).',
  },
  {
    id: 'gate-validation',
    title: 'Stage Gate Validation',
    emoji: '🚦',
    description: 'Stage advancement requirements and approval flow',
    members: ['validation/gates'],
    execution_flow:
      'Checked when all tasks in a stage are done + user/auto-approval triggers advancement. ' +
      'gateService.directAdvance validates gate requirements. ' +
      'isAutoApproval controls whether gates advance automatically or need CEO approval.',
  },
  {
    id: 'qa-bug-routing',
    title: 'QA Bug Routing',
    emoji: '🐛',
    description: 'QA report parsing and bug task routing back to engineering',
    members: ['validation/qa-bug-routing'],
    contracts: ['BUG_FIXES', 'QA_RECOMMENDATION'],
    execution_flow:
      'Runs after a qa-test-report task completes. ' +
      'qaBugRoutingService.processQaCompletion parses BUG_FIXES markers → creates engineering bug-fix tasks. ' +
      'QA_RECOMMENDATION marker controls whether the project passes QA or needs another round.',
  },
  {
    id: 'manual-work-detection',
    title: 'Manual Work Detection',
    emoji: '✋',
    description: 'Detects manual git commits and creates retroactive task records',
    contracts: ['MANUAL_WORK_PARSING'],
    execution_flow:
      'Runs during pipeline execution when pipelineExecutor detects commits not tied to a task. ' +
      'MANUAL_WORK_PARSING extracts commit metadata to create retroactive task records.',
  },
  {
    id: 'pipeline-execution',
    title: 'Pipeline Execution',
    emoji: '⏯️',
    description: 'Orchestrates task ordering, manual work detection, and pipeline state',
    members: ['validation/pipeline-execution'],
    execution_flow:
      'Entry point: taskRunnerService.runPipeline → pipelineExecutor.executePipeline. ' +
      'Iterates STAGE_ORDER, runs tasks in sort_order within each stage. ' +
      'Handles inter-task delays, stage gate checks, abort signals, SSE progress events. ' +
      'Persists pipeline run state + log to pipeline_runs table.',
  },
  {
    id: 'impact-assessment',
    title: 'Impact Assessment',
    emoji: '📊',
    description: 'Analyses impact of brief changes on tasks and project state',
    members: ['validation/impact-assessment'],
    execution_flow:
      'Triggered when a project brief is updated. ' +
      'impactService analyses which existing tasks are affected by the change. ' +
      'Produces impact report with re-work recommendations.',
  },
  {
    id: 'ai-review',
    title: 'AI Review (the OS reviewing itself)',
    emoji: '🤖',
    description: "How the AI Review feature works — the OS managing its own prompts",
    members: ['prompt/ai-review-system', 'prompt/ai-review-apply', 'prompt/verify-review', 'prompt/verify-changes'],
    execution_flow:
      'Triggered via POST /api/os/workflows/:id/review or /cli-review. ' +
      '1. ai-review-system prompt instructs the LLM to review a workflow\'s constituent definitions. ' +
      '2. LLM returns recommendations with target_definition_id attribution. ' +
      '3. ai-review-apply prompt instructs the LLM to produce concrete edits from accepted recommendations. ' +
      '4. verify-review + verify-changes prompts run a second LLM pass to validate the proposed changes.',
  },
]

// ─── meta workflows ───────────────────────────────────────────────────────

export const META_WORKFLOWS = [
  {
    id: 'governance-scheduling',
    title: 'Governance & Scheduling',
    emoji: '⚙️',
    description: 'Work queue, scheduler, job execution, persistent memory — the execution governance layer',
    member_query: { definition_type: 'governance' },
    execution_flow:
      'Members resolved dynamically via member_query (all definition_type=governance rows). ' +
      'Includes: scheduler/work-queue, scheduler/unified, scheduler/job-run-log, scheduler/job-memory, scheduler/scan-scheduler. ' +
      'These systems run continuously — the unified scheduler dispatches jobs, the work queue orders them, ' +
      'job-run-log + job-memory persist execution history.',
  },
]

// ─── public exports ───────────────────────────────────────────────────────

/** Stable list of all workflows in the registry, in display order. */
export const ALL_WORKFLOWS = [
  ...TASK_WORKFLOWS.map((w) => ({ ...w, category: 'task' })),
  ...OPERATIONAL_WORKFLOWS.map((w) => ({ ...w, category: 'operational' })),
  ...META_WORKFLOWS.map((w) => ({ ...w, category: 'meta' })),
]

export function findWorkflowById(id) {
  return ALL_WORKFLOWS.find((w) => w.id === id) ?? null
}

export const WORKFLOW_CATEGORIES = ['task', 'operational', 'meta']
