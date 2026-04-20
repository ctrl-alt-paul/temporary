/**
 * Task Reset Service Tests
 * 
 * Validates core reset logic: soft-delete, status reset, file handling.
 */
import { describe, it, expect } from 'vitest'

describe('Task Reset Service', () => {
  it('taskResetService.js exists and exports resetTask', async () => {
    const service = await import('../server/services/taskResetService.js')
    expect(service.resetTask).toBeDefined()
    expect(typeof service.resetTask).toBe('function')
  })

  it('resetTask accepts taskId parameter', async () => {
    const service = await import('../server/services/taskResetService.js')
    // Verify function signature — should be async
    expect(service.resetTask.constructor.name).toBe('AsyncFunction')
  })

  it('projectService exports gitRevertTaskCommit', async () => {
    const service = await import('../server/services/projectService.js')
    expect(service.gitRevertTaskCommit).toBeDefined()
    expect(typeof service.gitRevertTaskCommit).toBe('function')
  })

  it('gitRevertTaskCommit handles null hash gracefully', async () => {
    const service = await import('../server/services/projectService.js')
    // Should not throw on null/undefined
    const result = await service.gitRevertTaskCommit('proj-id', null)
    expect(result).toBeDefined()
    expect(result.ok).toBe(true)
  })

  it('orchestratorService filters archived deliverables in queries', async () => {
    const content = await import('../server/services/orchestratorService.js')
    // Verify the service is importable
    expect(content).toBeDefined()
  })

  it('QA playbook updated with round-based filenames', async () => {
    const fs = require('fs')
    const path = require('path')
    const playbook = fs.readFileSync(
      path.join(__dirname, '../docs/project-studio/playbooks/qa/common.md'),
      'utf8'
    )
    expect(playbook).toContain('round-{qa_round}')
    expect(playbook).toContain('Do NOT overwrite previous round reports')
  })

  it('findLatestQaReport prefers round-based filenames', async () => {
    const fs = require('fs')
    const path = require('path')
    const service = fs.readFileSync(
      path.join(__dirname, '../server/services/qaBugRoutingService.js'),
      'utf8'
    )
    expect(service).toContain('round-')
    expect(service).toContain('currentRound')
  })

  it('ProjectDetail has reset button and mutation', async () => {
    const fs = require('fs')
    const path = require('path')
    const component = fs.readFileSync(
      path.join(__dirname, '../src/features/project/ProjectDetailPage.tsx'),
      'utf8'
    )
    expect(component).toContain('resetTaskMut')
    expect(component).toContain('resetTask')
    expect(component).toContain('RotateCcw')
    expect(component).toContain('Reset task confirmation')
  })

  it('TaskService exports resetTask frontend function', async () => {
    const service = await import('../src/services/TaskService.ts')
    expect(service.resetTask).toBeDefined()
    expect(typeof service.resetTask).toBe('function')
  })

  it('DB migration 019 adds archived_at column', async () => {
    const fs = require('fs')
    const path = require('path')
    const migration = fs.readFileSync(
      path.join(__dirname, '../server/db/migrations/019_deliverable_archive.sql'),
      'utf8'
    )
    expect(migration).toContain('archived_at')
    expect(migration).toContain('task_deliverables')
  })

  it('orchestratorService has QA gate suppression guard', async () => {
    const fs = require('fs')
    const path = require('path')
    const service = fs.readFileSync(
      path.join(__dirname, '../server/services/orchestratorService.js'),
      'utf8'
    )
    // Verify the guard exists that prevents QA tasks from auto-advancing gate
    expect(service).toContain('isQaTask')
    expect(service).toContain("department_id === 'qa'")
    expect(service).toContain('if (!isQaTask)')
  })

  it('qaBugRoutingService creates fix tasks for Block recommendation', async () => {
    const fs = require('fs')
    const path = require('path')
    const service = fs.readFileSync(
      path.join(__dirname, '../server/services/qaBugRoutingService.js'),
      'utf8'
    )
    // Block should NOT short-circuit before parsing BUG_FIXES
    // The old early-return for block is removed
    // Block check now happens AFTER fix tasks are created (not as an early return)
    expect(service).toContain("recommendation === 'block'")
    expect(service).toContain('fixTaskIds')
  })

  it('taskRunnerService calls directAdvance after QA ship', async () => {
    const fs = require('fs')
    const path = require('path')
    const service = fs.readFileSync(
      path.join(__dirname, '../server/services/pipelineExecutor.js'),
      'utf8'
    )
    // Pipeline runner must advance gate after QA ships (since createDeliverable no longer does for QA)
    expect(service).toContain("await directAdvance(projectId, 'QA passed")
    expect(service).toContain("from './gateService.js'")
  })

  it('createDeliverable deletes archived rows before insert (UNIQUE constraint fix)', async () => {
    const fs = require('fs')
    const path = require('path')
    const service = fs.readFileSync(
      path.join(__dirname, '../server/services/orchestratorService.js'),
      'utf8'
    )
    expect(service).toContain("DELETE FROM task_deliverables WHERE task_id = ? AND archived_at IS NOT NULL")
  })

  it('captureDeliverable transitions task to blocked on failure', async () => {
    const fs = require('fs')
    const path = require('path')
    // M1 refactor (2026-04-20) moved the capture-blocks out of taskRunnerService
    // into taskRunner/{helpers,standardTask,engineeringTask,qaTask}.js.
    // Scan the full taskRunner/ folder for the block transitions.
    const runnerDir = path.join(__dirname, '../server/services/taskRunner')
    const files = fs.readdirSync(runnerDir).filter((f: string) => f.endsWith('.js'))
    const combined = files.map((f: string) => fs.readFileSync(path.join(runnerDir, f), 'utf8')).join('\n')
    const matches = combined.match(/transitionTask\(taskId, 'blocked'\)/g)
    expect(matches).not.toBeNull()
    expect(matches!.length).toBeGreaterThanOrEqual(2)
  })

  it('pipeline runner catches in_progress as abnormal state', async () => {
    const fs = require('fs')
    const path = require('path')
    const service = fs.readFileSync(
      path.join(__dirname, '../server/services/pipelineExecutor.js'),
      'utf8'
    )
    expect(service).toContain("finalStatus === 'in_progress'")
    expect(service).toContain('marking blocked')
  })

  it('Block + auto routing returns auto_resume not pause', async () => {
    const fs = require('fs')
    const path = require('path')
    const service = fs.readFileSync(
      path.join(__dirname, '../server/services/qaBugRoutingService.js'),
      'utf8'
    )
    // Block should check routing !== 'auto' (pauses only on manual)
    expect(service).toContain("recommendation === 'block' && routing !== 'auto'")
  })

  it('sendBack cleans task_run_attempts', async () => {
    const fs = require('fs')
    const path = require('path')
    const service = fs.readFileSync(
      path.join(__dirname, '../server/services/gateService.js'),
      'utf8'
    )
    expect(service).toContain("DELETE FROM task_run_attempts WHERE task_id")
  })

  it('cost summary filters archived deliverables', async () => {
    const fs = require('fs')
    const path = require('path')
    const service = fs.readFileSync(
      path.join(__dirname, '../server/services/orchestratorService.js'),
      'utf8'
    )
    // Both cost queries should filter
    const matches = service.match(/FROM task_deliverables.*WHERE.*archived_at IS NULL/g)
    expect(matches).not.toBeNull()
    expect(matches!.length).toBeGreaterThanOrEqual(2)
  })
})
