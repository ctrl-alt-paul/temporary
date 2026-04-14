/**
 * Pipeline + Settings Integration Tests
 *
 * Tests that the pipeline respects all new settings:
 * - Per-stage engine routing
 * - Configurable timeout
 * - Auto-retry
 * - Execution settings
 * - Stage engine/model resolution priority chain
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

// ── Helpers ─────────────────────────────────────────────────────────────

let cliEngine: typeof import('../server/services/cliEngineService.js')
let stageSettings: typeof import('../server/services/stageSettingsService.js')

beforeAll(async () => {
  cliEngine = await import('../server/services/cliEngineService.js')
  stageSettings = await import('../server/services/stageSettingsService.js')
})

// ── Migration Integrity ─────────────────────────────────────────────────

describe('Migration files', () => {
  it('has all migration files', () => {
    const files = readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort()
    expect(files).toHaveLength(41)
  })

  it('024 adds execution settings columns', () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, '024_execution_settings.sql'), 'utf8')
    expect(sql).toContain('timeout_enabled')
    expect(sql).toContain('timeout_minutes')
    expect(sql).toContain('auto_retry_enabled')
    expect(sql).toContain('auto_retry_max')
  })

  it('025 adds per-stage engine columns', () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, '025_per_stage_engine.sql'), 'utf8')
    expect(sql).toContain('engine_override')
    expect(sql).toContain('model_engine_override')
  })

  it('026 creates project_reviews table', () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, '026_dex_review.sql'), 'utf8')
    expect(sql).toContain('project_reviews')
    expect(sql).toContain('scorecard_json')
    expect(sql).toContain('summary_json')
    expect(sql).toContain('assessment')
  })
})

// ── Engine Resolution Priority Chain ────────────────────────────────────

describe('Engine resolution priority chain: Task → Stage → Project', () => {
  it('task override wins over everything', () => {
    const result = cliEngine.getEffectiveEngine(
      { build_engine: 'openclaw' },
      { engine_override: 'cursor', stage: 'build' },
      'claude-code' // stage override
    )
    expect(result).toBe('cursor')
  })

  it('stage override wins over project default', () => {
    const result = cliEngine.getEffectiveEngine(
      { build_engine: 'openclaw' },
      { engine_override: null, stage: 'spec' },
      'claude-code' // stage override
    )
    expect(result).toBe('claude-code')
  })

  it('project default used when no task or stage override', () => {
    const result = cliEngine.getEffectiveEngine(
      { build_engine: 'claude-code' },
      { engine_override: null, stage: 'build' },
      null // no stage override
    )
    expect(result).toBe('claude-code')
  })

  it('defaults to openclaw when everything is null', () => {
    const result = cliEngine.getEffectiveEngine(
      {},
      { engine_override: null, stage: 'spec' },
      null
    )
    expect(result).toBe('openclaw')
  })
})

// ── Auto Resolution ─────────────────────────────────────────────────────

describe('Auto engine resolution per stage', () => {
  const stages = ['spec', 'design', 'build', 'test', 'launch', 'maintain', 'grow']

  it('auto resolves build to claude-code', () => {
    const result = cliEngine.getEffectiveEngine(
      { build_engine: 'auto' },
      { engine_override: null, stage: 'build' }
    )
    expect(result).toBe('claude-code')
  })

  it('auto resolves non-build stages to openclaw', () => {
    for (const stage of stages.filter(s => s !== 'build')) {
      const result = cliEngine.getEffectiveEngine(
        { build_engine: 'auto' },
        { engine_override: null, stage }
      )
      expect(result).toBe('openclaw')
    }
  })

  it('stage-level auto also resolves per stage', () => {
    const buildResult = cliEngine.getEffectiveEngine(
      { build_engine: 'openclaw' },
      { engine_override: null, stage: 'build' },
      'auto'
    )
    expect(buildResult).toBe('claude-code')

    const specResult = cliEngine.getEffectiveEngine(
      { build_engine: 'openclaw' },
      { engine_override: null, stage: 'spec' },
      'auto'
    )
    expect(specResult).toBe('openclaw')
  })

  it('task-level auto also resolves per stage', () => {
    const buildResult = cliEngine.getEffectiveEngine(
      { build_engine: 'openclaw' },
      { engine_override: 'auto', stage: 'build' }
    )
    expect(buildResult).toBe('claude-code')

    const designResult = cliEngine.getEffectiveEngine(
      { build_engine: 'openclaw' },
      { engine_override: 'auto', stage: 'design' }
    )
    expect(designResult).toBe('openclaw')
  })
})

// ── Model Resolution ────────────────────────────────────────────────────

describe('Model resolution priority chain', () => {
  it('task model override wins', () => {
    const result = cliEngine.getEffectiveModel('cursor', { model_override: 'gpt-5' }, 'claude-4.6-sonnet')
    expect(result).toBe('gpt-5')
  })

  it('stage model used when no task override', () => {
    const result = cliEngine.getEffectiveModel('cursor', { model_override: null }, 'claude-4.6-sonnet')
    expect(result).toBe('claude-4.6-sonnet')
  })

  it('cursor defaults when nothing set', () => {
    const result = cliEngine.getEffectiveModel('cursor', { model_override: null }, null)
    expect(result).toBe('claude-4.6-sonnet-medium')
  })

  it('claude-code returns null (subscription default)', () => {
    const result = cliEngine.getEffectiveModel('claude-code', { model_override: null }, null)
    expect(result).toBeNull()
  })
})

// ── Execution Settings ──────────────────────────────────────────────────

describe('Execution settings service', () => {
  it('exports getExecutionSettings function', () => {
    expect(typeof stageSettings.getExecutionSettings).toBe('function')
  })

  it('exports updateExecutionSettings function', () => {
    expect(typeof stageSettings.updateExecutionSettings).toBe('function')
  })

  it('exports resolveStageEngine function', () => {
    expect(typeof stageSettings.resolveStageEngine).toBe('function')
  })

  it('exports resolveStageModel function', () => {
    expect(typeof stageSettings.resolveStageModel).toBe('function')
  })

  it('exports isAutoApproval function', () => {
    expect(typeof stageSettings.isAutoApproval).toBe('function')
  })

  it('exports getWireframeMode function', () => {
    expect(typeof stageSettings.getWireframeMode).toBe('function')
  })

  it('exports isWireframeTask function', () => {
    expect(typeof stageSettings.isWireframeTask).toBe('function')
  })
})

// ── Task Runner Integration Points ──────────────────────────────────────

describe('TaskRunner service exports', () => {
  let taskRunner: typeof import('../server/services/taskRunnerService.js')

  beforeAll(async () => {
    taskRunner = await import('../server/services/taskRunnerService.js')
  })

  it('exports runTask', () => {
    expect(typeof taskRunner.runTask).toBe('function')
  })

  it('exports runPipeline', () => {
    expect(typeof taskRunner.runPipeline).toBe('function')
  })

  it('exports abortTask', () => {
    expect(typeof taskRunner.abortTask).toBe('function')
  })

  it('exports cancelPipeline', () => {
    expect(typeof taskRunner.cancelPipeline).toBe('function')
  })

  it('exports addSseClient', () => {
    expect(typeof taskRunner.addSseClient).toBe('function')
  })
})

// ── Orchestrator CLI Prompt Building ────────────────────────────────────

describe('CLI prompt building for all task types', () => {
  let orchestrator: typeof import('../server/services/orchestratorService.js')

  beforeAll(async () => {
    orchestrator = await import('../server/services/orchestratorService.js')
  })

  it('exports buildCliTaskPrompt', () => {
    expect(typeof orchestrator.buildCliTaskPrompt).toBe('function')
  })

  it('exports buildTaskPrompt', () => {
    expect(typeof orchestrator.buildTaskPrompt).toBe('function')
  })
})

// ── Analytics Queries ───────────────────────────────────────────────────

describe('Analytics service', () => {
  let projectService: typeof import('../server/services/projectService.js')

  beforeAll(async () => {
    projectService = await import('../server/services/projectService.js')
  })

  it('exports getProjectAnalytics', () => {
    expect(typeof projectService.getProjectAnalytics).toBe('function')
  })

  it('exports getProjectReview', () => {
    expect(typeof projectService.getProjectReview).toBe('function')
  })

  it('exports saveProjectReview', () => {
    expect(typeof projectService.saveProjectReview).toBe('function')
  })
})

// ── Frontend Components ─────────────────────────────────────────────────

describe('Frontend components exist and are correct', () => {
  it('ProjectReport component exists', () => {
    const path = join(__dirname, '..', 'src', 'features', 'project', 'ProjectReport.tsx')
    const content = readFileSync(path, 'utf8')
    expect(content).toContain('ProjectReport')
    expect(content).toContain('getProjectAnalytics')
    expect(content).toContain('triggerDexReview')
    expect(content).toContain('ScoreBar')
    expect(content).toContain('MetricCard')
    expect(content).toContain('Stage Breakdown')
    expect(content).toContain('Engine Comparison')
    expect(content).toContain('Dex Review')
    expect(content).toContain('1st Pass')
  })

  it('StageSettingsDialog has 3 tabs', () => {
    const path = join(__dirname, '..', 'src', 'features', 'project', 'StageSettingsDialog.tsx')
    const content = readFileSync(path, 'utf8')
    expect(content).toContain("key: 'engine'")
    expect(content).toContain("key: 'approvals'")
    expect(content).toContain("key: 'execution'")
    expect(content).toContain('engine_override')
    expect(content).toContain('model_engine_override')
    expect(content).toContain('timeout_enabled')
    expect(content).toContain('auto_retry_enabled')
    expect(content).toContain('Priority')
    expect(content).toContain('Task override')
  })

  it('ProjectDetail has Report stage button', () => {
    const path = join(__dirname, '..', 'src', 'features', 'project', 'ProjectDetailPage.tsx')
    const content = readFileSync(path, 'utf8')
    expect(content).toContain("key: 'report'")
    expect(content).toContain("emoji: '📊'")
    expect(content).toContain('ProjectReport')
    // ElapsedTimer and LastActivityLabel are now in extracted StageContent
    const stageContentPath = join(__dirname, '..', 'src', 'features', 'project', 'StageContent.tsx')
    const stageContent = readFileSync(stageContentPath, 'utf8')
    expect(stageContent).toContain('ElapsedTimer')
    expect(stageContent).toContain('LastActivityLabel')
  })

  it('usePipelineRunner tracks lastActivity', () => {
    const path = join(__dirname, '..', 'src', 'hooks', 'usePipelineRunner.ts')
    const content = readFileSync(path, 'utf8')
    expect(content).toContain('lastActivity')
  })

  it('ProjectService has all new types and functions', () => {
    const path = join(__dirname, '..', 'src', 'services', 'ProjectService.ts')
    const content = readFileSync(path, 'utf8')
    const typesContent = readFileSync(join(__dirname, '..', 'src', 'types', 'project.ts'), 'utf8')
    expect(content).toContain('ExecutionSettings')
    expect(content).toContain('AnalyticsSummary')
    expect(content).toContain('ProjectAnalytics')
    expect(content).toContain('DexReview')
    expect(content).toContain('getExecutionSettings')
    expect(content).toContain('updateExecutionSettings')
    expect(content).toContain('getProjectAnalytics')
    expect(content).toContain('triggerDexReview')
    expect(content).toContain('getProjectReview')
    expect(typesContent).toContain('engine_override')
    expect(typesContent).toContain('model_engine_override')
  })
})

// ── Backend routing ─────────────────────────────────────────────────────

describe('Backend routes all task types to CLI', () => {
  it('taskRunnerService routes non-engineering tasks to CLI', () => {
    const path = join(__dirname, '..', 'server', 'services', 'taskRunnerService.js')
    const content = readFileSync(path, 'utf8')
    const pipelineContent = readFileSync(join(__dirname, '..', 'server', 'services', 'pipelineExecutor.js'), 'utf8')
    // Should NOT have the old isEngineeringBuild guard in executeTaskInner
    expect(content).toContain('runCliGenericTask')
    // Should route based on engine, not department
    expect(content).toContain("engine !== 'openclaw'")
    // Should have auto-retry in runTask
    expect(content).toContain('auto_retry_enabled')
    expect(content).toContain('_isRetry')
    // Should have hard-timeout plumbing (unified project-level timeout)
    expect(content).toContain('_hardTimeoutMs')
    expect(content).toContain('hardTimeoutMs')
    // Should have OC activity callback
    expect(content).toContain('onOcActivity')
    expect(content).toContain('OC_PROGRESS_THROTTLE_MS')
    // Pipeline should have auto-retry
    expect(pipelineContent).toContain('pipeExecSettings')
  })

  it('orchestratorService builds CLI prompts for all departments', () => {
    const path = join(__dirname, '..', 'server', 'services', 'orchestratorService.js')
    const content = readFileSync(path, 'utf8')
    // buildCliTaskPrompt should handle non-engineering
    expect(content).toContain("task.department_id === 'engineering'")
    expect(content).toContain('buildStandardPrompt')
    // Should strip TASK_COMPLETE markers
    expect(content).toContain('TASK_COMPLETE')
  })

  it('stageSettingsService has execution settings', () => {
    const path = join(__dirname, '..', 'server', 'services', 'stageSettingsService.js')
    const content = readFileSync(path, 'utf8')
    const projectContent = readFileSync(join(__dirname, '..', 'server', 'services', 'projectService.js'), 'utf8')
    expect(content).toContain('getExecutionSettings')
    expect(content).toContain('updateExecutionSettings')
    expect(content).toContain('resolveStageEngine')
    expect(content).toContain('resolveStageModel')
    expect(content).toContain('resolveAutoEngine')
    // Minimum timeout enforcement (moved to projectService.js)
    expect(projectContent).toContain('timeoutMinutes < 5')
    expect(projectContent).toContain('timeoutMinutes > 480')
    // Max retry enforcement (moved to projectService.js)
    expect(projectContent).toContain('autoRetryMax < 1')
    expect(projectContent).toContain('autoRetryMax > 5')
  })

  it('pipeline route has all new API endpoints', () => {
    const path = join(__dirname, '..', 'server', 'routes', 'pipeline.js')
    const content = readFileSync(path, 'utf8')
    expect(content).toContain('execution-settings')
    expect(content).toContain('analytics')
    expect(content).toContain('dex-review')
    expect(content).toContain('review')
    expect(content).toContain('runDexReview')
  })
})

// ── Edge Cases ──────────────────────────────────────────────────────────

describe('Edge cases', () => {
  it('invalid engine override falls back to project default', () => {
    const result = cliEngine.getEffectiveEngine(
      { build_engine: 'claude-code' },
      { engine_override: 'nonexistent', stage: 'build' }
    )
    expect(result).toBe('claude-code')
  })

  it('null stage override passes through to project default', () => {
    const result = cliEngine.getEffectiveEngine(
      { build_engine: 'cursor' },
      { engine_override: null, stage: 'build' },
      null
    )
    expect(result).toBe('cursor')
  })

  it('empty string engine override treated as null', () => {
    const result = cliEngine.getEffectiveEngine(
      { build_engine: 'cursor' },
      { engine_override: '', stage: 'build' },
      null
    )
    expect(result).toBe('cursor')
  })

  it('wireframe task detection works by type', () => {
    expect(stageSettings.isWireframeTask({ task_type: 'wireframe', stage: 'design' })).toBe(true)
  })

  it('wireframe task detection works by title fallback', () => {
    expect(stageSettings.isWireframeTask({ task_type: 'feature', stage: 'design', title: 'Create wireframe mockups' })).toBe(true)
  })

  it('non-wireframe task is not detected as wireframe', () => {
    expect(stageSettings.isWireframeTask({ task_type: 'feature', stage: 'design', title: 'Visual system design' })).toBe(false)
  })
})
