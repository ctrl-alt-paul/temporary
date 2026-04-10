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
    task_prompt: 'task-prompt/engineering',
    cli_prompt: 'task-prompt/cli',
    runtime_modules: {
      static: 'engineering/testing-static',
      service: 'engineering/testing-service',
    },
  },
  product: {
    common_playbook: 'product/common',
    task_prompt: 'task-prompt/standard',
    cli_prompt: 'task-prompt/cli',
  },
  design: {
    common_playbook: 'design/common',
    task_prompt: 'task-prompt/standard',
    cli_prompt: 'task-prompt/cli',
  },
  qa: {
    common_playbook: 'qa/common',
    task_prompt: 'task-prompt/standard',
    cli_prompt: 'task-prompt/cli',
  },
  ops: {
    common_playbook: 'ops/common',
    task_prompt: 'task-prompt/standard',
    cli_prompt: 'task-prompt/cli',
  },
  marketing: {
    common_playbook: 'marketing/common',
    task_prompt: 'task-prompt/standard',
    cli_prompt: 'task-prompt/cli',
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
  },
  {
    id: 'engineering-integration',
    department: 'engineering',
    task_type: 'integration',
    emoji: '🔗',
    title: 'Engineering · Integration tasks',
    description: 'Final build/test integration check before deployment',
    primary_playbook: 'engineering/integration',
  },
  {
    id: 'engineering-launch',
    department: 'engineering',
    task_type: 'launch',
    emoji: '🚀',
    title: 'Engineering · Launch tasks',
    description: 'Deployment + release checklist',
    primary_playbook: 'engineering/launch',
  },
  {
    id: 'engineering-scaffolding',
    department: 'engineering',
    task_type: 'scaffolding',
    emoji: '🏗️',
    title: 'Engineering · Scaffolding tasks',
    description: 'Initial project skeleton setup',
    primary_playbook: 'engineering/scaffolding',
  },
  {
    id: 'engineering-assessment',
    department: 'engineering',
    task_type: 'assessment',
    emoji: '🔬',
    title: 'Engineering · Assessment tasks',
    description: 'Project assessment producing PROJECT_META + tech recommendations',
    primary_playbook: 'engineering/assessment',
  },
  {
    id: 'engineering-readme',
    department: 'engineering',
    task_type: 'readme',
    emoji: '📝',
    title: 'Engineering · README tasks',
    description: 'README + docs writing for an engineering project',
    primary_playbook: 'engineering/readme',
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
  },
  {
    id: 'product-task-sizing',
    department: 'product',
    task_type: 'task-sizing',
    emoji: '📏',
    title: 'Product · Task-sizing tasks',
    description: 'Estimating + decomposing tasks',
    primary_playbook: 'product/task-sizing',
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
  },
  {
    id: 'design-wireframe',
    department: 'design',
    task_type: 'wireframe',
    emoji: '📐',
    title: 'Design · Wireframe tasks',
    description: 'Wireframes + interaction maps',
    primary_playbook: 'design/wireframe',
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
  },
  {
    id: 'ideas-lab',
    title: 'Ideas Lab',
    emoji: '💡',
    description: 'Idea exploration sessions with canvas extraction',
    members: ['ideas-lab/system-prompt'],
    contracts: ['CANVAS_EXTRACT'],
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
  },
  {
    id: 'discovery-scan',
    title: 'Discovery Scan',
    emoji: '🔎',
    description: 'Scheduled discovery scans for new opportunities',
    members: ['discovery/scan-prompts', 'scheduler/scan-scheduler'],
  },
  {
    id: 'dex-review',
    title: 'Dex Review',
    emoji: '👁️',
    description: 'Project quality + cost review',
    members: ['review/dex-review', 'validation/dex-review'],
  },
  {
    id: 'task-runner-completion',
    title: 'Task Completion Enforcement',
    emoji: '✅',
    description: 'Detects task completion, nudges agents, enforces timeouts',
    members: ['task-runner/nudge'],
    contracts: ['TASK_COMPLETE'],
  },
  {
    id: 'spec-task-creation',
    title: 'Spec → Task Creation',
    emoji: '📦',
    description: 'Parses TASK_PLAN markers in spec deliverables to create downstream tasks',
    contracts: ['TASK_PLAN', 'PROJECT_META'],
  },
  {
    id: 'gate-validation',
    title: 'Stage Gate Validation',
    emoji: '🚦',
    description: 'Stage advancement requirements and approval flow',
    members: ['validation/gates'],
  },
  {
    id: 'qa-bug-routing',
    title: 'QA Bug Routing',
    emoji: '🐛',
    description: 'QA report parsing and bug task routing back to engineering',
    members: ['validation/qa-bug-routing'],
    contracts: ['BUG_FIXES', 'QA_RECOMMENDATION'],
  },
  {
    id: 'manual-work-detection',
    title: 'Manual Work Detection',
    emoji: '✋',
    description: 'Detects manual git commits and creates retroactive task records',
    contracts: ['MANUAL_WORK_PARSING'],
  },
  {
    id: 'pipeline-execution',
    title: 'Pipeline Execution',
    emoji: '⏯️',
    description: 'Orchestrates task ordering, manual work detection, and pipeline state',
    members: ['validation/pipeline-execution'],
  },
  {
    id: 'impact-assessment',
    title: 'Impact Assessment',
    emoji: '📊',
    description: 'Analyses impact of brief changes on tasks and project state',
    members: ['validation/impact-assessment'],
  },
  {
    id: 'ai-review',
    title: 'AI Review (the OS reviewing itself)',
    emoji: '🤖',
    description: "How the AI Review feature works — the OS managing its own prompts",
    members: ['prompt/ai-review-system', 'prompt/ai-review-apply', 'prompt/verify-review', 'prompt/verify-changes'],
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
