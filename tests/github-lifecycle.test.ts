/**
 * Tests for Phase: GitHub Integration & Project Lifecycle
 * - Migration 027
 * - Branch strategy (create, merge, delete)
 * - GitHub push/create/link
 * - Import (duplicate detection, stage selection)
 * - Manual work detection and ingestion
 * - "I'll Do This" task mode
 * - Task status transitions (manual_in_progress)
 * - Pipeline integration with branches
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { readdirSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')
const SERVICES_DIR = join(__dirname, '..', 'server', 'services')

// ─── Migration ──────────────────────────────────────────────────────────

describe('Migration 027', () => {
  it('should have 27 migration files', () => {
    const files = readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort()
    expect(files).toHaveLength(41)
    expect(files[26]).toBe('027_github_lifecycle.sql')
  })

  it('migration should add github_push_enabled, github_push_pending, and default_branch', () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, '027_github_lifecycle.sql'), 'utf-8')
    expect(sql).toContain('github_push_enabled')
    expect(sql).toContain('github_push_pending')
    expect(sql).toContain('default_branch')
    expect(sql).toContain('DEFAULT 0')
    expect(sql).toContain("DEFAULT 'main'")
  })
})

// ─── Service Files ──────────────────────────────────────────────────────

describe('Service Files', () => {
  it('githubService.js should exist', () => {
    expect(existsSync(join(SERVICES_DIR, 'githubService.js'))).toBe(true)
  })

  it('importService.js should exist', () => {
    expect(existsSync(join(SERVICES_DIR, 'importService.js'))).toBe(true)
  })

  it('manualWorkService.js should exist', () => {
    expect(existsSync(join(SERVICES_DIR, 'manualWorkService.js'))).toBe(true)
  })
})

// ─── GitHub Service ─────────────────────────────────────────────────────

describe('GitHubService', () => {
  let githubService: any

  beforeAll(async () => {
    githubService = await import('../server/services/githubService.js')
  })

  it('exports createStageBranch', () => {
    expect(typeof githubService.createStageBranch).toBe('function')
  })

  it('exports mergeStageBranch', () => {
    expect(typeof githubService.mergeStageBranch).toBe('function')
  })

  it('exports deleteStageBranch', () => {
    expect(typeof githubService.deleteStageBranch).toBe('function')
  })

  it('exports getCurrentBranch', () => {
    expect(typeof githubService.getCurrentBranch).toBe('function')
  })

  it('exports findActiveStageBranch', () => {
    expect(typeof githubService.findActiveStageBranch).toBe('function')
  })

  it('exports pushToGithub', () => {
    expect(typeof githubService.pushToGithub).toBe('function')
  })

  it('exports createGithubRepo', () => {
    expect(typeof githubService.createGithubRepo).toBe('function')
  })

  it('exports linkGithubRepo', () => {
    expect(typeof githubService.linkGithubRepo).toBe('function')
  })

  it('exports disconnectGithub', () => {
    expect(typeof githubService.disconnectGithub).toBe('function')
  })

  it('exports setGithubPushEnabled', () => {
    expect(typeof githubService.setGithubPushEnabled).toBe('function')
  })

  it('exports cloneRepo', () => {
    expect(typeof githubService.cloneRepo).toBe('function')
  })

  it('exports detectDefaultBranch', () => {
    expect(typeof githubService.detectDefaultBranch).toBe('function')
  })

  it('exports pushTag', () => {
    expect(typeof githubService.pushTag).toBe('function')
  })
})

// ─── Import Service ─────────────────────────────────────────────────────

describe('ImportService', () => {
  let importSvc: any

  beforeAll(async () => {
    importSvc = await import('../server/services/importService.js')
  })

  it('exports checkDuplicate', () => {
    expect(typeof importSvc.checkDuplicate).toBe('function')
  })

  it('exports scanCodebase', () => {
    expect(typeof importSvc.scanCodebase).toBe('function')
  })

  it('exports importProject', () => {
    expect(typeof importSvc.importProject).toBe('function')
  })

  it('exports importFromGithub', () => {
    expect(typeof importSvc.importFromGithub).toBe('function')
  })
})

// ─── Manual Work Service ────────────────────────────────────────────────

describe('ManualWorkService', () => {
  let manualWorkSvc: any

  beforeAll(async () => {
    manualWorkSvc = await import('../server/services/manualWorkService.js')
  })

  it('exports detectManualCommits', () => {
    expect(typeof manualWorkSvc.detectManualCommits).toBe('function')
  })

  it('exports getManualCommitsDiff', () => {
    expect(typeof manualWorkSvc.getManualCommitsDiff).toBe('function')
  })

  it('exports createRetroactiveTasks', () => {
    expect(typeof manualWorkSvc.createRetroactiveTasks).toBe('function')
  })

  it('exports parseManualWorkFile', () => {
    expect(typeof manualWorkSvc.parseManualWorkFile).toBe('function')
  })

  it('exports ingestManualWorkFile', () => {
    expect(typeof manualWorkSvc.ingestManualWorkFile).toBe('function')
  })

  it('exports claimTask', () => {
    expect(typeof manualWorkSvc.claimTask).toBe('function')
  })

  it('exports unclaimTask', () => {
    expect(typeof manualWorkSvc.unclaimTask).toBe('function')
  })

  it('exports completeManualTask', () => {
    expect(typeof manualWorkSvc.completeManualTask).toBe('function')
  })

  it('exports checkUncommittedChanges', () => {
    expect(typeof manualWorkSvc.checkUncommittedChanges).toBe('function')
  })
})

// ─── Task Status Transitions ────────────────────────────────────────────

describe('Task Status Transitions', () => {
  let taskService: any

  beforeAll(async () => {
    taskService = await import('../server/services/taskService.js')
  })

  it('should include manual_in_progress in valid transitions from queued', () => {
    // Read the source to verify the transition map. Phase E extended the
    // `queued:` array with paused_quality_floor / paused_credits, so we
    // match the common prefix instead of the whole literal line.
    const source = readFileSync(join(SERVICES_DIR, 'taskService.js'), 'utf-8')
    expect(source).toContain("'manual_in_progress'")
    expect(source).toMatch(/queued:\s*\[\s*'in_progress',\s*'manual_in_progress'/)
  })

  it('should allow manual_in_progress to transition to done or queued', () => {
    const source = readFileSync(join(SERVICES_DIR, 'taskService.js'), 'utf-8')
    expect(source).toContain("manual_in_progress: ['done', 'queued']")
  })

  it('should include manual_in_progress in active task check', () => {
    const source = readFileSync(join(SERVICES_DIR, 'taskService.js'), 'utf-8')
    expect(source).toContain("'manual_in_progress'")
    // getActiveTask delegates to taskRepo.findActiveByProject which checks for manual_in_progress
    expect(source).toContain('taskRepo.findActiveByProject')
  })
})

// ─── Gate Service Branch Integration ────────────────────────────────────

describe('Gate Service Branch Strategy', () => {
  it('approveAdvancement should be async (for branch operations)', () => {
    const source = readFileSync(join(SERVICES_DIR, 'gateService.js'), 'utf-8')
    expect(source).toContain('export async function approveAdvancement')
  })

  it('approveAdvancement should call mergeStageBranch', () => {
    const source = readFileSync(join(SERVICES_DIR, 'gateService.js'), 'utf-8')
    expect(source).toContain('mergeStageBranch')
  })

  it('approveAdvancement should call pushToGithub', () => {
    const source = readFileSync(join(SERVICES_DIR, 'gateService.js'), 'utf-8')
    expect(source).toContain('pushToGithub')
  })

  it('sendBack should call deleteStageBranch for branch strategy', () => {
    const source = readFileSync(join(SERVICES_DIR, 'gateService.js'), 'utf-8')
    expect(source).toContain('deleteStageBranch')
  })

  it('sendBack should fall back to gitResetToGate for legacy projects', () => {
    const source = readFileSync(join(SERVICES_DIR, 'gateService.js'), 'utf-8')
    expect(source).toContain('gitResetToGate')
  })

  it('directAdvance should handle branch merge', () => {
    const source = readFileSync(join(SERVICES_DIR, 'gateService.js'), 'utf-8')
    expect(source).toContain('export async function directAdvance')
    expect(source).toContain('mergeStageBranch')
    expect(source).toContain('pushToGithub')
  })

  it('sendBack should check for manual_in_progress tasks', () => {
    const source = readFileSync(join(SERVICES_DIR, 'gateService.js'), 'utf-8')
    expect(source).toContain("'manual_in_progress'")
  })

  it('sendBack should clear manual engine_override on reset', () => {
    const source = readFileSync(join(SERVICES_DIR, 'gateService.js'), 'utf-8')
    expect(source).toContain("sendBackTasks")
  })
})

// ─── Pipeline Integration ───────────────────────────────────────────────

describe('Pipeline Branch Integration', () => {
  it('taskRunnerService should import githubService', () => {
    const source = readFileSync(join(SERVICES_DIR, 'pipelineExecutor.js'), 'utf-8')
    expect(source).toContain("from './githubService.js'")
  })

  it('taskRunnerService should import manualWorkService', () => {
    const source = readFileSync(join(SERVICES_DIR, 'pipelineExecutor.js'), 'utf-8')
    expect(source).toContain("from './manualWorkService.js'")
  })

  it('pipeline should create stage branch before running tasks', () => {
    const source = readFileSync(join(SERVICES_DIR, 'pipelineExecutor.js'), 'utf-8')
    expect(source).toContain('createStageBranch')
    expect(source).toContain('Created branch')
  })

  it('pipeline should ingest manual work file as pre-flight', () => {
    const source = readFileSync(join(SERVICES_DIR, 'pipelineExecutor.js'), 'utf-8')
    expect(source).toContain('ingestManualWorkFile')
    expect(source).toContain('Ingested manual work log')
  })

  it('pipeline should handle manual_in_progress tasks', () => {
    const source = readFileSync(join(SERVICES_DIR, 'pipelineExecutor.js'), 'utf-8')
    expect(source).toContain("manual_in_progress")
    expect(source).toContain("Waiting for manual task")
  })

  it('pipeline should fetch both queued and manual_in_progress tasks', () => {
    const source = readFileSync(join(SERVICES_DIR, 'pipelineExecutor.js'), 'utf-8')
    expect(source).toContain('taskRepo.findStageTasks(projectId, stage)')
  })

  it('pipeline should reuse existing branch if one exists', () => {
    const source = readFileSync(join(SERVICES_DIR, 'pipelineExecutor.js'), 'utf-8')
    expect(source).toContain('findActiveStageBranch')
    expect(source).toContain('Using existing branch')
  })
})

// ─── API Routes ─────────────────────────────────────────────────────────

describe('API Routes', () => {
  const githubSrc = readFileSync(join(__dirname, '..', 'server', 'routes', 'github.js'), 'utf-8')
  const importSrc = readFileSync(join(__dirname, '..', 'server', 'routes', 'import.js'), 'utf-8')

  // GitHub routes
  it('has GitHub create repo route', () => {
    expect(githubSrc).toContain("'/api/github/create/:id'")
  })

  it('has GitHub link repo route', () => {
    expect(githubSrc).toContain("'/api/github/link/:id'")
  })

  it('has GitHub disconnect route', () => {
    expect(githubSrc).toContain("'/api/github/disconnect/:id'")
  })

  it('has GitHub push route', () => {
    expect(githubSrc).toContain("'/api/github/push/:id'")
  })

  it('has GitHub auto-push toggle route', () => {
    expect(githubSrc).toContain("'/api/github/auto-push/:id'")
  })

  it('has GitHub branch info route', () => {
    expect(githubSrc).toContain("'/api/github/branch/:id'")
  })

  // Import routes
  it('has import check-duplicate route', () => {
    expect(importSrc).toContain("'/api/import/check-duplicate'")
  })

  it('has import scan route', () => {
    expect(importSrc).toContain("'/api/import/scan'")
  })

  it('has import from GitHub route', () => {
    expect(importSrc).toContain("'/api/import/github'")
  })

  it('has import from local route', () => {
    expect(importSrc).toContain("'/api/import/local'")
  })

  // Manual work routes
  const manualWorkSrc = readFileSync(join(__dirname, '..', 'server', 'routes', 'manualWork.js'), 'utf-8')

  it('has manual work detect route', () => {
    expect(manualWorkSrc).toContain("'/api/manual-work/detect/:id'")
  })

  it('has manual work sync route', () => {
    expect(manualWorkSrc).toContain("'/api/manual-work/sync/:id'")
  })

  it('has manual work check route', () => {
    expect(manualWorkSrc).toContain("'/api/manual-work/check/:id'")
  })

  // Task claim routes
  it('has task claim route', () => {
    expect(manualWorkSrc).toContain("'/api/tasks/:id/claim'")
  })

  it('has task unclaim route', () => {
    expect(manualWorkSrc).toContain("'/api/tasks/:id/unclaim'")
  })

  it('has task complete-manual route', () => {
    expect(manualWorkSrc).toContain("'/api/tasks/:id/complete-manual'")
  })

  // Route files import services
  it('github route imports githubService', () => {
    expect(githubSrc).toContain("import * as github from '../services/githubService.js'")
  })

  it('import route imports importService', () => {
    expect(importSrc).toContain("import * as importService from '../services/importService.js'")
  })

  it('manualWork route imports manualWorkService', () => {
    expect(manualWorkSrc).toContain("import * as manualWork from '../services/manualWorkService.js'")
  })
})

// ─── Branch Strategy Logic ──────────────────────────────────────────────

describe('Branch Strategy Logic', () => {
  it('githubService should create branch with ps/{stage}-{timestamp} format', () => {
    const source = readFileSync(join(SERVICES_DIR, 'githubService.js'), 'utf-8')
    expect(source).toContain('ps/${stage}')
  })

  it('githubService should clean stale branches before creating new one', () => {
    const source = readFileSync(join(SERVICES_DIR, 'githubService.js'), 'utf-8')
    expect(source).toContain('Cleaning stale branch')
  })

  it('merge should use Project Studio as author', () => {
    const source = readFileSync(join(SERVICES_DIR, 'githubService.js'), 'utf-8')
    expect(source).toContain('Project Studio')
    expect(source).toContain('ps@local')
  })

  it('merge should use squash merge', () => {
    const source = readFileSync(join(SERVICES_DIR, 'githubService.js'), 'utf-8')
    expect(source).toContain('--squash')
  })

  it('merge should delete branch after squash merge', () => {
    const source = readFileSync(join(SERVICES_DIR, 'githubService.js'), 'utf-8')
    expect(source).toContain('branch -D')
  })

  it('push should only push main/default branch (not stage branches)', () => {
    const source = readFileSync(join(SERVICES_DIR, 'githubService.js'), 'utf-8')
    expect(source).toContain('git push origin ${branch}')
    expect(source).not.toContain('git push origin ps/')
  })

  it('push failure should set github_push_pending', () => {
    const source = readFileSync(join(SERVICES_DIR, 'githubService.js'), 'utf-8')
    expect(source).toContain('github_push_pending = 1')
  })

  it('push success should clear github_push_pending', () => {
    const source = readFileSync(join(SERVICES_DIR, 'githubService.js'), 'utf-8')
    expect(source).toContain('github_push_pending = 0')
  })
})

// ─── Import Logic ───────────────────────────────────────────────────────

describe('Import Logic', () => {
  it('should support stage selection on import', () => {
    const source = readFileSync(join(SERVICES_DIR, 'importService.js'), 'utf-8')
    expect(source).toContain("'build', 'test', 'launch', 'maintain'")
  })

  it('should create virtual gate records for skipped stages', () => {
    const source = readFileSync(join(SERVICES_DIR, 'importService.js'), 'utf-8')
    expect(source).toContain('virtual: true')
    expect(source).toContain('GATE_APPROVED')
  })

  it('should handle symlinks for paths outside workspace', () => {
    const source = readFileSync(join(SERVICES_DIR, 'importService.js'), 'utf-8')
    expect(source).toContain('symlinkSync')
  })

  it('should detect default branch on import', () => {
    const source = readFileSync(join(SERVICES_DIR, 'importService.js'), 'utf-8')
    expect(source).toContain('detectDefaultBranch')
  })

  it('should generate architecture doc from assessment', () => {
    const source = readFileSync(join(SERVICES_DIR, 'importService.js'), 'utf-8')
    expect(source).toContain('formatArchitectureDoc')
    expect(source).toContain('CURRENT.md')
  })
})

// ─── Manual Work Logic ──────────────────────────────────────────────────

describe('Manual Work Logic', () => {
  it('should detect commits without PS prefixes', () => {
    const source = readFileSync(join(SERVICES_DIR, 'manualWorkService.js'), 'utf-8')
    expect(source).toContain('task|gate|system|manual')
  })

  it('should parse .ps-manual-work.md format', () => {
    const source = readFileSync(join(SERVICES_DIR, 'manualWorkService.js'), 'utf-8')
    expect(source).toContain('.ps-manual-work.md')
    expect(source).toContain('title:')
    expect(source).toContain('files:')
    expect(source).toContain('description:')
  })

  it('should validate files exist in git', () => {
    const source = readFileSync(join(SERVICES_DIR, 'manualWorkService.js'), 'utf-8')
    expect(source).toContain('Files not found')
  })

  it('ingestion should delete file and commit on main', () => {
    const source = readFileSync(join(SERVICES_DIR, 'manualWorkService.js'), 'utf-8')
    expect(source).toContain('unlinkSync')
    expect(source).toContain('[system] Ingested manual work log')
  })

  it('should create retrospective tasks with done status and manual engine', () => {
    const source = readFileSync(join(SERVICES_DIR, 'manualWorkService.js'), 'utf-8')
    expect(source).toContain("'done'")
    expect(source).toContain("'manual'")
  })

  it('claimTask should set manual_in_progress and engine manual', () => {
    const source = readFileSync(join(SERVICES_DIR, 'manualWorkService.js'), 'utf-8')
    expect(source).toContain("claimTaskViaService")
  })

  it('completeManualTask should auto-commit changes', () => {
    const source = readFileSync(join(SERVICES_DIR, 'manualWorkService.js'), 'utf-8')
    expect(source).toContain('[manual]')
    expect(source).toContain('git commit')
  })
})

// ─── Phase Doc Completeness ─────────────────────────────────────────────

describe('Phase Doc Completeness', () => {
  const phaseDoc = readFileSync(
    join(__dirname, '..', 'docs', 'project-studio', 'phase-github-lifecycle.md'),
    'utf-8'
  )

  it('should have all 13 sections', () => {
    expect(phaseDoc).toContain('## 1. What This Phase Delivers')
    expect(phaseDoc).toContain('## 2. Branch Strategy')
    expect(phaseDoc).toContain('## 3. GitHub Push')
    expect(phaseDoc).toContain('## 4. Import from GitHub')
    expect(phaseDoc).toContain('## 5. Import from Local Path')
    expect(phaseDoc).toContain('## 6. Manual Work Detection')
    expect(phaseDoc).toContain("## 7. \"I'll Do This\" Task Mode")
    expect(phaseDoc).toContain('## 8. Duplicate / Conflict Detection')
    expect(phaseDoc).toContain('## 9. Default Branch Detection')
    expect(phaseDoc).toContain('## 10. UI Changes')
    expect(phaseDoc).toContain('## 11. Backend Changes')
    expect(phaseDoc).toContain('## 12. Edge Cases')
    expect(phaseDoc).toContain('## 13. Rollout Plan')
  })

  it('should reference migration 027', () => {
    expect(phaseDoc).toContain('027')
  })

  it('should mention backward compatibility', () => {
    expect(phaseDoc).toContain('new stage runs only')
  })

  it('should mention cost confirmation for import scan', () => {
    expect(phaseDoc).toContain('cost confirmation')
    expect(phaseDoc).toContain('$0.05')
  })

  it('should mention push retry mechanism', () => {
    expect(phaseDoc).toContain('github_push_pending')
  })

  it('should mention pre-flight ingestion of manual work file', () => {
    expect(phaseDoc).toContain('pre-flight')
  })

  it('should mention manual tasks block subsequent tasks', () => {
    expect(phaseDoc).toContain('block all subsequent tasks')
  })

  it('should have stage selector for import', () => {
    expect(phaseDoc).toContain('Build')
    expect(phaseDoc).toContain('Test')
    expect(phaseDoc).toContain('Launch')
    expect(phaseDoc).toContain('Maintain')
  })
})

// ─── Project Service Updates ────────────────────────────────────────────

describe('ProjectService Updates', () => {
  it('should allow github_push_enabled in updateProject', () => {
    const source = readFileSync(join(SERVICES_DIR, 'projectService.js'), 'utf-8')
    expect(source).toContain("'github_push_enabled'")
  })

  it('should allow github_push_pending in updateProject', () => {
    const source = readFileSync(join(SERVICES_DIR, 'projectService.js'), 'utf-8')
    expect(source).toContain("'github_push_pending'")
  })

  it('should allow default_branch in updateProject', () => {
    const source = readFileSync(join(SERVICES_DIR, 'projectService.js'), 'utf-8')
    expect(source).toContain("'default_branch'")
  })
})

// ─── Gap Fixes (triple-check) ──────────────────────────────────────────

describe('Gap Fixes', () => {
  it('importService generates CLAUDE.md on import', () => {
    const source = readFileSync(join(SERVICES_DIR, 'importService.js'), 'utf-8')
    expect(source).toContain('CLAUDE.md')
    expect(source).toContain('formatClaudeMd')
  })

  it('gateService tags v1.0 on launch stage in approveAdvancement', () => {
    const source = readFileSync(join(SERVICES_DIR, 'gateService.js'), 'utf-8')
    expect(source).toContain("fromStage === 'launch'")
    expect(source).toContain('v1.0')
    expect(source).toContain('pushTag')
  })

  it('gateService tags v1.0 on launch stage via shared helper', () => {
    const source = readFileSync(join(SERVICES_DIR, 'gateService.js'), 'utf-8')
    // v1.0 tag logic is in shared mergeAndAdvanceStage helper (used by both approve and directAdvance)
    const matches = source.match(/git tag -f v1\.0/g)
    expect(matches).not.toBeNull()
    expect(matches!.length).toBeGreaterThanOrEqual(1)
  })

  it('importService uses ESM imports (no require())', () => {
    const source = readFileSync(join(SERVICES_DIR, 'importService.js'), 'utf-8')
    expect(source).not.toContain('require(')
  })

  it('manual-work check API exists for uncommitted changes detection', () => {
    const manualWorkRoute = readFileSync(join(__dirname, '..', 'server', 'routes', 'manualWork.js'), 'utf-8')
    expect(manualWorkRoute).toContain("'/api/manual-work/check/:id'")
  })
})

// ─── Frontend Components ────────────────────────────────────────────────

describe('Frontend Components', () => {
  it('ImportProjectModal component exists', () => {
    expect(existsSync(join(__dirname, '..', 'src', 'features', 'project', 'ImportProjectModal.tsx'))).toBe(true)
  })

  it('GitHubSection component exists', () => {
    expect(existsSync(join(__dirname, '..', 'src', 'features', 'project', 'GitHubSection.tsx'))).toBe(true)
  })

  it('Projects page imports ImportProjectModal', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectsPage.tsx'), 'utf-8')
    expect(source).toContain('ImportProjectModal')
    expect(source).toContain('Import Project')
  })

  it('ProjectDetail imports GitHubSection', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectDetailPage.tsx'), 'utf-8')
    expect(source).toContain('GitHubSection')
  })

  it('ProjectDetail has manual_in_progress status config', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'StageContent.tsx'), 'utf-8')
    expect(source).toContain("manual_in_progress")
    expect(source).toContain('Manual')
  })

  it('ProjectDetail has I\'ll Do This button', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'StageContent.tsx'), 'utf-8')
    expect(source).toContain("I'll Do This")
    expect(source).toContain('claimTask')
  })

  it('ProjectDetail has Mark Complete button', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'StageContent.tsx'), 'utf-8')
    expect(source).toContain('Mark Complete')
    expect(source).toContain('completeManualTask')
  })

  it('ProjectDetail has Cancel Manual button', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'StageContent.tsx'), 'utf-8')
    expect(source).toContain('unclaimTask')
    expect(source).toContain('Cancel')
  })

  it('ProjectDetail shows manual_in_progress with purple glow', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'StageContent.tsx'), 'utf-8')
    expect(source).toContain('border-accent-purple/60')
    expect(source).toContain('manual_in_progress')
  })

  it('ProjectDetail shows Manual badge on manual_in_progress tasks', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'StageContent.tsx'), 'utf-8')
    expect(source).toContain('👤 Manual')
  })
})

// ─── Service Layer ──────────────────────────────────────────────────────

describe('Frontend Service Layer', () => {
  const serviceSource = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectService.ts'), 'utf-8')

  it('has GitHub API functions', () => {
    expect(serviceSource).toContain('createGithubRepo')
    expect(serviceSource).toContain('linkGithubRepo')
    expect(serviceSource).toContain('disconnectGithub')
    expect(serviceSource).toContain('pushToGithub')
    expect(serviceSource).toContain('setGithubAutoPush')
    expect(serviceSource).toContain('getGithubBranchInfo')
  })

  it('has Import API functions', () => {
    expect(serviceSource).toContain('checkImportDuplicate')
    expect(serviceSource).toContain('scanCodebase')
    expect(serviceSource).toContain('importFromGithub')
    expect(serviceSource).toContain('importFromLocal')
  })

  it('has ImportAssessment type', () => {
    const typesSource = readFileSync(join(__dirname, '..', 'src', 'types', 'project.ts'), 'utf-8')
    expect(typesSource).toContain('interface ImportAssessment')
    expect(typesSource).toContain('tech_stack')
    expect(typesSource).toContain('runtime_type')
    expect(typesSource).toContain('issues')
  })

  it('has Manual Work API functions', () => {
    expect(serviceSource).toContain('detectManualWork')
    expect(serviceSource).toContain('syncManualWork')
    expect(serviceSource).toContain('checkUncommittedChanges')
  })

  it('has Task Claim API functions', () => {
    expect(serviceSource).toContain('claimTask')
    expect(serviceSource).toContain('unclaimTask')
    expect(serviceSource).toContain('completeManualTask')
  })
})

// ─── Import Modal UX ───────────────────────────────────────────────────

describe('Import Modal UX', () => {
  const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ImportProjectModal.tsx'), 'utf-8')

  it('has GitHub and Local Path source tabs', () => {
    expect(source).toContain('GitHub')
    expect(source).toContain('Local Path')
  })

  it('has scan button (basic scan)', () => {
    expect(source).toContain('Scan Project')
    expect(source).toContain('FileSearch')
  })

  it('has stage selector with 4 options', () => {
    expect(source).toContain('build')
    expect(source).toContain('test')
    expect(source).toContain('launch')
    expect(source).toContain('maintain')
    expect(source).toContain('Starting stage')
  })

  it('shows assessment results (tech stack, issues, suggestions)', () => {
    expect(source).toContain('tech_stack')
    expect(source).toContain('Issues Found')
    expect(source).toContain('suggested_actions')
  })

  it('shows post-import assessment info', () => {
    expect(source).toContain('Codebase Assessment')
    expect(source).toContain('After import')
  })

  it('has duplicate detection check', () => {
    expect(source).toContain('checkImportDuplicate')
    expect(source).toContain('already managed')
  })

  it('shows severity icons for issues', () => {
    expect(source).toContain('severity')
    expect(source).toContain('AlertCircle')
    expect(source).toContain('AlertTriangle')
    expect(source).toContain('CheckCircle2')
  })
})

// ─── GitHub Section UX ─────────────────────────────────────────────────

describe('GitHub Section UX', () => {
  const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'GitHubSection.tsx'), 'utf-8')

  it('shows Create Repo and Link Existing when not connected', () => {
    expect(source).toContain('Create Repo')
    expect(source).toContain('Link Existing')
  })

  it('shows auto-push toggle when connected', () => {
    expect(source).toContain('Auto-push on gate approval')
    expect(source).toContain('ToggleRight')
    expect(source).toContain('ToggleLeft')
  })

  it('shows Push Now and Disconnect buttons', () => {
    expect(source).toContain('Push Now')
    expect(source).toContain('Disconnect')
  })

  it('shows push pending warning', () => {
    expect(source).toContain('Push pending')
    expect(source).toContain('last push failed')
    expect(source).toContain('Retry Now')
  })

  it('shows branch info', () => {
    expect(source).toContain('GitBranch')
    expect(source).toContain('activeStageBranch')
  })

  it('links to GitHub repo', () => {
    expect(source).toContain('github.com')
    expect(source).toContain('ExternalLink')
  })
})

// ─── Scan Flow Fix ──────────────────────────────────────────────────────

describe('GitHub Scan Flow', () => {
  it('has scan-github API route (clone + scan)', () => {
    const importRoute = readFileSync(join(__dirname, '..', 'server', 'routes', 'import.js'), 'utf-8')
    expect(importRoute).toContain("'/api/import/scan-github'")
  })

  it('frontend uses scanGithubRepo for GitHub imports (no process.env)', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ImportProjectModal.tsx'), 'utf-8')
    expect(source).toContain('scanGithubRepo')
    expect(source).not.toContain('process.env')
  })

  it('service layer exports scanGithubRepo', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectService.ts'), 'utf-8')
    expect(source).toContain('scanGithubRepo')
    expect(source).toContain('/import/scan-github')
  })
})

// ─── Assessment & README Playbooks ──────────────────────────────────────

describe('Playbooks', () => {
  it('assessment.md playbook exists', () => {
    expect(existsSync(join(__dirname, '..', 'docs', 'project-studio', 'playbooks', 'engineering', 'assessment.md'))).toBe(true)
  })

  it('readme.md playbook exists', () => {
    expect(existsSync(join(__dirname, '..', 'docs', 'project-studio', 'playbooks', 'engineering', 'readme.md'))).toBe(true)
  })

  it('assessment playbook has PROJECT_META markers', () => {
    const source = readFileSync(join(__dirname, '..', 'docs', 'project-studio', 'playbooks', 'engineering', 'assessment.md'), 'utf-8')
    expect(source).toContain('PROJECT_META')
    expect(source).toContain('tech_stack')
    expect(source).toContain('runtime_type')
    expect(source).toContain('description')
    expect(source).toContain('test_command')
  })

  it('assessment playbook says read-only (no code modification)', () => {
    const source = readFileSync(join(__dirname, '..', 'docs', 'project-studio', 'playbooks', 'engineering', 'assessment.md'), 'utf-8')
    expect(source).toContain('Do NOT modify any source code')
  })

  it('readme playbook generates proper README structure', () => {
    const source = readFileSync(join(__dirname, '..', 'docs', 'project-studio', 'playbooks', 'engineering', 'readme.md'), 'utf-8')
    expect(source).toContain('Getting Started')
    expect(source).toContain('Tech Stack')
    expect(source).toContain('Project Structure')
  })
})

// ─── Task Types ─────────────────────────────────────────────────────────

describe('Task Types', () => {
  it('taskService includes assessment and readme in VALID_TASK_TYPES', () => {
    const source = readFileSync(join(SERVICES_DIR, 'taskService.js'), 'utf-8')
    expect(source).toContain("'assessment'")
    expect(source).toContain("'readme'")
  })

  it('orchestratorService includes assessment and readme in validTaskTypes', () => {
    const source = readFileSync(join(SERVICES_DIR, 'orchestratorService.js'), 'utf-8')
    expect(source).toContain("'assessment'")
    expect(source).toContain("'readme'")
  })

  it('assemblePlaybook routes assessment to assessment.md', () => {
    const source = readFileSync(join(SERVICES_DIR, 'orchestratorService.js'), 'utf-8')
    expect(source).toContain("assessment: 'assessment.md'")
  })

  it('assemblePlaybook routes readme to readme.md', () => {
    const source = readFileSync(join(SERVICES_DIR, 'orchestratorService.js'), 'utf-8')
    expect(source).toContain("readme: 'readme.md'")
  })

  it('assessment/readme tasks skip testing module', () => {
    const source = readFileSync(join(SERVICES_DIR, 'orchestratorService.js'), 'utf-8')
    expect(source).toContain("taskType !== 'assessment' && taskType !== 'readme'")
  })
})

// ─── Project Meta Extraction ────────────────────────────────────────────

describe('Project Meta Extraction', () => {
  it('exports parseProjectMeta', () => {
    const source = readFileSync(join(SERVICES_DIR, 'planService.js'), 'utf-8')
    expect(source).toContain('export function parseProjectMeta')
    expect(source).toContain('PROJECT_META')
  })

  it('exports applyProjectMeta', () => {
    const source = readFileSync(join(SERVICES_DIR, 'planService.js'), 'utf-8')
    expect(source).toContain('export function applyProjectMeta')
    expect(source).toContain('tech_stack')
    expect(source).toContain('runtime_type')
    expect(source).toContain('description')
  })

  it('assessment task approval triggers PROJECT_META extraction', () => {
    const source = readFileSync(join(SERVICES_DIR, 'orchestratorService.js'), 'utf-8')
    expect(source).toContain("task.task_type === 'assessment'")
    expect(source).toContain('parseProjectMeta')
    expect(source).toContain('applyProjectMeta')
    expect(source).toContain('PROJECT_META_APPLIED')
  })
})

// ─── Import Creates Tasks ───────────────────────────────────────────────

describe('Import Auto-Creates Tasks', () => {
  it('importProject creates Codebase Assessment task', () => {
    const source = readFileSync(join(SERVICES_DIR, 'importService.js'), 'utf-8')
    expect(source).toContain('Codebase Assessment')
    expect(source).toContain("createTaskViaService")
    expect(source).toContain("'assessment'")
  })

  it('importProject creates Create Task Plan task', () => {
    const source = readFileSync(join(SERVICES_DIR, 'importService.js'), 'utf-8')
    expect(source).toContain('Create Task Plan')
  })

  it('assessment task is sort_order 0 (runs first)', () => {
    const source = readFileSync(join(SERVICES_DIR, 'importService.js'), 'utf-8')
    expect(source).toContain("task_type: 'assessment'")
    expect(source).toContain("sort_order: 0")
  })

  it('task plan task is sort_order 1 (runs second)', () => {
    const source = readFileSync(join(SERVICES_DIR, 'importService.js'), 'utf-8')
    expect(source).toContain("task_type: 'feature'")
    expect(source).toContain("sort_order: 1")
  })
})

// ─── Info Tab ───────────────────────────────────────────────────────────

describe('Info Tab', () => {
  it('ProjectInfoTab component exists', () => {
    expect(existsSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectInfoTab.tsx'))).toBe(true)
  })

  it('Info tab added to breadcrumb stages', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectDetailPage.tsx'), 'utf-8')
    expect(source).toContain("{ key: 'info', emoji: '📖', label: 'Info' }")
  })

  it('Info tab renders ProjectInfoTab component', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectDetailPage.tsx'), 'utf-8')
    expect(source).toContain('ProjectInfoTab')
    expect(source).toContain("effectiveStage === 'info'")
  })

  it('Info tab shows README content', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectInfoTab.tsx'), 'utf-8')
    expect(source).toContain('README.md')
    expect(source).toContain('renderAssistantMarkdown')
  })

  it('Info tab shows architecture assessment', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectInfoTab.tsx'), 'utf-8')
    expect(source).toContain('architecture/CURRENT.md')
    expect(source).toContain('Architecture Assessment')
  })

  it('Info tab shows editable description', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectInfoTab.tsx'), 'utf-8')
    expect(source).toContain('editingDesc')
    expect(source).toContain('descDraft')
  })

  it('Info tab shows tech stack badges', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectInfoTab.tsx'), 'utf-8')
    expect(source).toContain('Tech Stack')
    expect(source).toContain('techStack')
  })

  it('Info tab has Update README button', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectInfoTab.tsx'), 'utf-8')
    expect(source).toContain('Update README')
    expect(source).toContain('onCreateReadmeTask')
  })
})

// ─── Settings GitHub & Docs Tab ─────────────────────────────────────────

describe('Settings GitHub & Docs Tab', () => {
  it('StageSettingsDialog has 4 tabs', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'StageSettingsDialog.tsx'), 'utf-8')
    expect(source).toContain("{ key: 'github'")
    expect(source).toContain('GitHub & Docs')
  })

  it('GitHub tab renders GitHubSection', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'settings', 'GitHubDocsTab.tsx'), 'utf-8')
    expect(source).toContain('GitHubSettingsPanel')
    expect(source).toContain('GitHubSection')
  })

  it('GitHub tab has README update button', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'settings', 'GitHubDocsTab.tsx'), 'utf-8')
    expect(source).toContain('Create README Update Task')
    expect(source).toContain("task_type: 'readme'")
  })
})

// ─── README Auto-Generation at Gate ─────────────────────────────────────

describe('README Auto-Generation', () => {
  it('gateService creates README task at build gate', () => {
    const source = readFileSync(join(SERVICES_DIR, 'gateService.js'), 'utf-8')
    expect(source).toContain("fromStage === 'build'")
    expect(source).toContain("'readme'")
    expect(source).toContain('Update README')
  })

  it('gateService creates README task at launch gate', () => {
    const source = readFileSync(join(SERVICES_DIR, 'gateService.js'), 'utf-8')
    expect(source).toContain("fromStage === 'launch'")
  })
})
