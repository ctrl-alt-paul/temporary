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
      'OC path: sendWithStallDetection polls for TASK_COMPLETE every 2 min, nudges up to 2×, hard aborts at 30 min. ' +
      'CLI path: spawns child process, no stall detection, timeout via cli_timeout_ms; on failure discards git changes to baseline hash and re-spawns (Claude Code can resume session with feedback instead). ' +
      '4. Agent writes code, then signals TASK_COMPLETE (OC) or exits 0 (CLI). ' +
      '5. processEngineeringCompletion → validationService runs: files_changed (required), tests_written (feature only, required), tests_pass (required if test_command configured), app_runs (required if verify_command configured), architecture_doc_updated (required only if new source files added), acceptance_criteria (advisory). ' +
      '6. On pass → git commit → pending_review (auto-approved to done if configured); on fail → feedback loop up to MAX_VALIDATION_ATTEMPTS=3; on max fail → blocked.',
    connections: ['task-runner-completion', 'spec-task-creation'],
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
      '3. Dispatched to OC gateway or CLI engine (see engineering-feature for path details). ' +
      '4. processEngineeringCompletion → validationService runs all checks; architecture_doc update is always required for integration tasks. ' +
      '5. On pass → git commit → pending_review → done.',
    connections: ['task-runner-completion'],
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
      '3. processEngineeringCompletion → validationService runs standard checks (architecture_doc conditional on new source files). ' +
      '4. On pass → git commit → pending_review → done.',
    connections: ['task-runner-completion'],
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
      '4. processEngineeringCompletion → validationService checks: files_changed (required), tests_pass (optional — passes with required:false if test_command not configured), architecture_doc exists (must create docs/architecture/CURRENT.md). ' +
      '5. On pass → git commit → pending_review → done.',
    connections: ['task-runner-completion'],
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
      '3. Agent produces PROJECT_META marker in response; planService.applyProjectMeta updates project fields (tech_stack, runtime_type, description, entry_points, test_command). ' +
      '4. processEngineeringCompletion → validationService runs standard checks (minus tests_written). ' +
      '5. On pass → git commit → pending_review → done.',
    connections: ['task-runner-completion', 'spec-task-creation'],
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
      '3. processEngineeringCompletion → validationService runs standard checks (minus tests_written). ' +
      '4. On pass → git commit → pending_review → done. ' +
      'Note: README tasks are auto-created by gateService at build→test and launch→maintain gates.',
    connections: ['task-runner-completion', 'gate-validation'],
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
      '4. validateDeliverable checks task_plan_present (regex for <!--TASK_PLAN...TASK_PLAN-->) + task_plan_valid (JSON: requires tasks[] with title/stage/department_id, plus runtime_type field). ' +
      '5. planService.createTasksFromPlan parses TASK_PLAN to create downstream tasks; clears existing queued tasks, updates runtime_type, auto-configures services if service/node/python, auto-creates wireframe task if design tasks exist but wireframe missing. ' +
      '6. On pass → done.',
    connections: ['spec-task-creation'],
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
    connections: ['task-runner-completion'],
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
      '4. validateDeliverable checks design_files exist in docs/design/ (≥1 .md file required). ' +
      '5. On pass → done.',
    connections: ['task-runner-completion'],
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
      '2. buildStandardPrompt detects wireframe from task_type or title (fallback: if stage=design and title contains "wireframe", overrides to wireframe). ' +
      '3. Agent writes HTML wireframes to docs/design/wireframes/. ' +
      '4. validateDeliverable checks wireframe_files (index.html required, min 500 bytes). ' +
      '5. On pass → done. ' +
      'Note: wireframe tasks may be auto-created by planService when spec TASK_PLAN includes design tasks but no wireframe.',
    connections: ['task-runner-completion', 'spec-task-creation'],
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
      '2. buildStandardPrompt injects testing instructions (service names, ports, preview URLs) + QA round context (round number, prior bug fixes). ' +
      'CLI QA path: if non-openclaw engine and test_command configured, runProjectTests injects test output as preamble to prompt. ' +
      '3. Agent writes test report to docs/qa/round-{N}.md. ' +
      '4. validateQaReport checks report on disk: recommendation line (Ship ✅ / Fix Required 🟡 / Block 🔴) + BUG_FIXES block validity. ' +
      '5. processQaCompletion parses BUG_FIXES + QA_RECOMMENDATION markers → consolidates bugs (critical get individual tasks, non-criticals grouped into max ~3 tasks) → creates engineering bug-fix tasks + QA re-test task. ' +
      '6. On ship → done; on fix_required → routes to qa-bug-routing; MAX_QA_ROUNDS=3 forces pause regardless.',
    connections: ['qa-bug-routing', 'task-runner-completion'],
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
      '4. validateDeliverable checks published_url (here.now URL required) + ops_report exists (≥1 .md in docs/ops/). ' +
      '5. On pass → done.',
    connections: ['task-runner-completion'],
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
    connections: ['task-runner-completion'],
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
      'projectChatPromptBuilder assembles system prompt (brief summary, tasks, canvas state, validation summary, next_recommended_sort_order) → written to temp file for CLI --append-system-prompt-file. ' +
      'PS_EXTRACT parses canvas blocks (sections: proposed_tasks, task_changes, removals, brief_changes). ' +
      'PROJECT_CHAT_STRUCTURED_SCHEMA validates structured operations (add_task, edit_task, remove_task, reorder, add_decision, add_question, brief_change). ' +
      'processCliOperations validates ops (task IDs exist, valid stages/priorities/sort_order) → canvasApplyService applies confirmed changes to DB. ' +
      'On rejected ops: buildTaskCorrectionPrompt triggers retry with corrected context.',
    connections: ['impact-assessment'],
  },
  {
    id: 'ideas-lab',
    title: 'Ideas Lab',
    emoji: '💡',
    description: 'Idea exploration sessions with canvas extraction, brief generation, and project creation',
    members: ['ideas-lab/system-prompt'],
    contracts: ['CANVAS_EXTRACT'],
    execution_flow:
      'Runs on Dex chat messages in Ideas Lab mode. ' +
      'ideasLabPromptBuilder assembles system prompt → gateway streaming session. ' +
      'CANVAS_EXTRACT parses structured idea canvases from responses (sections: name, description, problem, users, features, design, tech, scale, monetisation, competitive, constraints, risks, metrics, decisions, questions). ' +
      'generateBrief requires ≥4 filled canvas sections; produces brief with MoSCoW features (must/should/could/wontHave). ' +
      'approveBrief → createProjectFromBrief creates a new project record. ' +
      'On brief v2+ with existing project tasks: triggers impact-assessment workflow (createImpactAssessment diffs old vs new brief).',
    connections: ['impact-assessment', 'spec-task-creation'],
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
      'Triggered when a proposal/idea/project requests market validation (entryType: proposal, idea, project, standalone). ' +
      '1. gatherContext dispatches to buildContextFromProposal/Idea/Project/Description. ' +
      '2. generateSearchQueries produces 10 queries (standard) or 25 (deep) → braveBatchSearch. ' +
      '3. preamble prompt sets context. Section loop over VALIDATION_SECTIONS runs each section prompt with validate callback. ' +
      '4. challenge prompt runs adversarial analysis via CHALLENGE_SCHEMA. ' +
      '5. section-schemas validate structured output. market-validation scores the result (recommendation + confidence). ' +
      '6. createTasksFromReport can extract next_steps + pre_launch_requirements into project tasks. ' +
      'Validation summary is also injected into project-chat system prompt for ongoing context.',
    connections: ['project-chat'],
  },
  {
    id: 'discovery-scan',
    title: 'Discovery Scan',
    emoji: '🔎',
    description: 'Scheduled discovery scans for new opportunities',
    members: ['discovery/scan-prompts', 'scheduler/scan-scheduler'],
    execution_flow:
      'Three scan modes: open (opportunity discovery), competitive (competitor monitoring), feature (project-specific improvements). ' +
      'scan-scheduler triggers on cron schedule; manual scans via API. ' +
      'Depth: quick (basic search) or deep (expanded queries on strong signals). ' +
      'Open scan: Brave search → LLM → smartMerge (dedup by 60% title overlap) → optional deep pass on top 3 strong-signal proposals. ' +
      'Competitive scan: searches competitor activity, tags target_project_id. ' +
      'Feature scan: loads project + brief context, forces type to feature/improvement. ' +
      'Auto-escalation: quick scans with strong signals auto-trigger deep scan. ' +
      'Results stored as new proposals in proposals table.',
    connections: ['governance-scheduling'],
  },
  {
    id: 'project-review-chat',
    title: 'Project Review Chat',
    emoji: '🔍',
    description: 'Interactive review of a project run — reads session transcripts, deliverables, and audit trail to diagnose failures and suggest OS fixes',
    members: ['review/task-execution', 'review/code-quality', 'review/workflow-rules', 'review/full'],
    execution_flow:
      'Triggered from the project detail page (Review Project button or per-task Review button). ' +
      'Opens a review chat session with a specialised system prompt. ' +
      'The agent reads task_run_attempts, fetches session transcripts from the gateway, checks deliverables and validation results, ' +
      'then suggests fixes to playbooks, prompts, and validation rules. ' +
      'No canvas or operations — read-only analysis + discussion.',
    connections: ['project-chat'],
  },
  {
    id: 'dex-review',
    title: 'Dex Review',
    emoji: '👁️',
    description: 'Project quality + cost review',
    members: ['review/dex-review', 'validation/dex-review'],
    execution_flow:
      'Triggered manually or on stage gate. ' +
      'dexReviewService gathers analytics (done/total tasks, cost, tokens, duration, first-pass rate, quality score) + brief + task summaries (with engine detection via last_session_key) + transcript summaries → builds review prompt → gateway call. ' +
      'Response parsed via section markers: ### SCORECARD (JSON array: task scores 1-5), ### SUMMARY (JSON: overall_score, costs, rates, issues, recommendations), ### ASSESSMENT (markdown prose 200-500 words). ' +
      'validation/dex-review checks the review output for required sections. ' +
      'Result saved via saveProjectReview.',
  },
  {
    id: 'task-runner-completion',
    title: 'Task Completion Enforcement',
    emoji: '✅',
    description: 'Detects task completion, nudges agents, enforces timeouts — runs DURING every task workflow',
    members: ['task-runner/nudge'],
    contracts: ['TASK_COMPLETE'],
    execution_flow:
      'Runs continuously during task execution (cross-cutting — active for ALL task workflows). ' +
      'OC path: sendWithStallDetection polls for TASK_COMPLETE marker; after STALL_THRESHOLD_MS=5min without progress → sends NUDGE_PROMPT (up to MAX_NUDGES=2). ' +
      'After TASK_TIMEOUT_MS=30min → hard abort via AbortController. ' +
      'CLI path: no stall detection; timeout via cli_timeout_ms from runtime_config (default 600s); completion detected by process exit code, not marker. ' +
      'On timeout with partial git diff → falls through to validation; on timeout with no diff → retry or block.',
  },
  {
    id: 'spec-task-creation',
    title: 'Spec → Task Creation',
    emoji: '📦',
    description: 'Parses TASK_PLAN/PROJECT_META markers to create downstream tasks — output feeds into all task workflows',
    contracts: ['TASK_PLAN', 'PROJECT_META'],
    execution_flow:
      'Runs after a product-spec task completes (cross-workflow: created tasks flow into task workflows). ' +
      'planService.parseTaskPlan extracts TASK_PLAN JSON from spec deliverable (tasks[] with title/stage/department_id, runtime_type, optional recommended_engine, skipped_stages, services[]). ' +
      'planService.createTasksFromPlan: clears existing queued tasks → updates runtime_type → sets build_engine from recommended_engine (only if currently openclaw) → auto-configures services if service/node/python → inserts tasks → auto-creates wireframe task if design tasks exist but wireframe missing. ' +
      'PROJECT_META updates project-level fields (tech_stack, runtime_type, description, entry_points, test_command) via planService.applyProjectMeta — typically from assessment tasks.',
    connections: ['product-spec', 'engineering-assessment'],
  },
  {
    id: 'gate-validation',
    title: 'Stage Gate Validation',
    emoji: '🚦',
    description: 'Stage advancement requirements, merge/branch strategy, and approval flow',
    members: ['validation/gates'],
    execution_flow:
      'Checked when all tasks in a stage are done + user/auto-approval triggers advancement. ' +
      'validateAdvancement enforces stage-specific rules: spec/design require ≥1 done task; build requires ALL tasks done; test requires ≥1 done task; launch has no task requirement. ' +
      'requestAdvancement logs GATE_ADVANCE_REQUESTED (pending:true); supports override with rationale ≥10 chars. ' +
      'approveAdvancement → mergeAndAdvanceStage: if active branch, mergeStageBranch → gitCommitGate → pushToGithub; if fromStage=launch, tags v1.0. ' +
      'directAdvance bypasses request/approve (used by pipeline after QA ship recommendation). ' +
      'Auto-creates README tasks (task_type:readme, sort_order:999) at build→test and launch→maintain gates. ' +
      'sendBack: cancels pipelines, deletes deliverables/attempts/transcripts, resets tasks to queued, deletes stage branch, moves project stage backward. ' +
      'resolveApproval (from stageSettingsService, authority-first + force_manual strict) controls whether gates advance automatically or need CEO approval.',
    connections: ['pipeline-execution', 'engineering-readme'],
  },
  {
    id: 'qa-bug-routing',
    title: 'QA Bug Routing',
    emoji: '🐛',
    description: 'QA report parsing, bug consolidation, and task routing back to engineering',
    members: ['validation/qa-bug-routing'],
    contracts: ['BUG_FIXES', 'QA_RECOMMENDATION'],
    execution_flow:
      'Runs after a qa-test-report task completes. ' +
      'processQaCompletion reads QA report from docs/qa/round-{N}.md → parseQaRecommendation (Ship ✅ / Fix Required 🟡 / Block 🔴) → parseBugFixes extracts <!--BUG_FIXES [...] BUG_FIXES--> JSON block. ' +
      'consolidateBugFixes groups bugs: critical bugs get individual tasks, non-criticals grouped into max ~3 tasks to reduce session count. ' +
      'createBugFixTasksAndRetest creates engineering bug-fix tasks (stage:build) + QA re-test task with incremented qa_round. ' +
      'MAX_QA_ROUNDS=3 forces pause regardless of routing. ' +
      'Routing (qa_bug_routing stage setting): pause (default, pipeline pauses for manual review) or auto (pipeline auto-resumes from build stage). ' +
      'Returns action: continue (ship/empty bugs), pause (block/max rounds/missing data), or auto_resume (fix_required with auto routing → pipeline re-enters build stage).',
    connections: ['qa-test-report', 'pipeline-execution'],
  },
  {
    id: 'manual-work-detection',
    title: 'Manual Work Detection',
    emoji: '✋',
    description: 'Detects manual git commits and creates retroactive task records',
    contracts: ['MANUAL_WORK_PARSING'],
    execution_flow:
      'Runs during pipeline execution when pipelineExecutor calls ingestManualWorkFile (pre-flight for each stage). ' +
      'MANUAL_WORK_PARSING: reads .ps-manual-work.md file + detects git commits not tied to a task via commit prefix detection. ' +
      'Creates retroactive task records for manual work discovered.',
    connections: ['pipeline-execution'],
  },
  {
    id: 'pipeline-execution',
    title: 'Pipeline Execution',
    emoji: '⏯️',
    description: 'Orchestrates task ordering, stage branches, manual work detection, and pipeline state',
    members: ['validation/pipeline-execution'],
    execution_flow:
      'Entry point: taskRunnerService.runPipeline → pipelineExecutor.executePipeline. ' +
      'Iterates STAGE_ORDER [spec, design, build, test, launch, maintain, grow] from startIdx. ' +
      'Per stage: checks resolveApproval (pauses if decision !== auto for stages beyond start); calls ingestManualWorkFile (pre-flight); creates/finds stage branch via githubService.createStageBranch/findActiveStageBranch. ' +
      'Per task: checks manual_in_progress (pause); checks isWireframeTask + resolveWireframeMode; calls startTask then executeTask. ' +
      'Post-task: handles blocked (auto-retry up to auto_retry_max with fresh cycles), review/pending_review (pause), unexpected statuses (error). ' +
      'QA auto-resume: if test/qa task processQaCompletion returns auto_resume, pipeline re-enters build stage (si = STAGE_ORDER.indexOf("build") - 1). ' +
      'Persists pipeline run state + log to pipeline_runs table. Emits SSE events: pipeline_started, pipeline_paused, stage_advanced, task_progress, qa_bugs_found, pipeline_complete. ' +
      'Recovery: recoverRunningPipelines on startup checks orphaned pipelines, scans chat history for TASK_COMPLETE_MARKER.',
    connections: ['task-runner-completion', 'gate-validation', 'qa-bug-routing', 'manual-work-detection'],
  },
  {
    id: 'impact-assessment',
    title: 'Impact Assessment',
    emoji: '📊',
    description: 'Analyses impact of brief changes on tasks and project state',
    members: ['validation/impact-assessment'],
    execution_flow:
      'Triggered when a project brief is updated (ideasService.generateBrief on version > 1 with existing project tasks). ' +
      'impactService.diffBriefs performs structural diff (special handling for MoSCoW features and risks/decisions). ' +
      'createAssessment creates impact_assessments row (status:pending) + one impact_assessment_items row per existing project task (all start impact_level:none, recommendation:keep). ' +
      'Status lifecycle: pending → analysing → ready → reviewed (or dismissed). Auto-dismisses on ready if no items have impact_level != none. ' +
      'Item recommendations: keep, modify, remove, defer. Each item can be decided: approved, dismissed, modified. ' +
      'Assessment auto-marks reviewed when all items decided. ' +
      'checkBriefStaleness detects canvas items created after the current brief.',
    connections: ['ideas-lab', 'project-chat'],
  },
  {
    id: 'ai-review',
    title: 'AI Review (the OS reviewing itself)',
    emoji: '🤖',
    description: "How the AI Review feature works — the OS managing its own prompts, via OC gateway or CLI agents",
    members: [
      'prompt/ai-review-system', 'prompt/ai-review-apply',
      'prompt/verify-review', 'prompt/verify-changes',
      'prompt/cli-review', 'prompt/cli-apply', 'prompt/cli-verify', 'prompt/cli-registry-update',
    ],
    execution_flow:
      'Triggered via POST /api/os/workflows/:id/review (OC gateway) or /cli-review (CLI agents). ' +
      'OC gateway path (osAiReviewService + osWorkflowAiReview): ' +
      '1. ai-review-system prompt (managed, DB-backed with hardcoded fallback) instructs LLM to review workflow definitions. ' +
      '2. LLM returns recommendations as JSON in <recommendations>...</recommendations> envelope, with target_definition_id attribution (fuzzy-matched against workflow members). ' +
      '3. ai-review-apply prompt instructs LLM to produce concrete edits from accepted recommendations; returns content in <content>...</content> envelope. ' +
      '4. verify-review + verify-changes prompts run a second LLM pass to validate the proposed changes. ' +
      'CLI agent path (osCliReviewService): ' +
      '1. buildReviewPrompt instructs CLI agent (Claude Code/Cursor) to read workflow files from filesystem; max 15 recommendations in <recommendations> envelope. ' +
      '2. buildApplyPrompt instructs agent to make file edits and run tests; returns <changes> envelope. ' +
      '3. buildVerifyPrompt runs independent agent to verify changes; returns <verification> envelope. ' +
      '4. dispatchRegistryUpdate instructs agent to audit and update osWorkflowRegistry.js and all importer files.',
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
      'Includes: scheduler/work-queue, scheduler/unified, scheduler/job-run-log, scheduler/job-memory, scheduler/scan-scheduler, scheduler/system-executor. ' +
      'schedulerService.tick runs every 60s: fetches due jobs from work queue, checks concurrency (MAX_CONCURRENT=2), checks per-job budget_cap_usd (pauses if avg cost > 120% of cap), checks global monthlyBudget (default $10). ' +
      'dispatch routes by job.type: task → runTask, pipeline → runPipeline, scan → createAndExecuteScan, generate_tasks → chatCompletion, general → sendAndStream with job memory file, system → dispatchSystem with allowlisted execFile. ' +
      'Retry: exponential backoff [60s, 5m, 15m], max from job.max_retries (default 3). ' +
      'general jobs get persistent memory via jobMemoryService + MEMORY_PROMPT_TEMPLATE. ' +
      'system jobs execute structured steps via execFile against SYSTEM_COMMAND_ALLOWLIST, with per-step timeouts and process cancellation. ' +
      'Notifications: notify_on_complete via dashboard, telegram, or both.',
    connections: ['discovery-scan', 'pipeline-execution'],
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
