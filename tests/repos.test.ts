/**
 * Repository layer tests — verify repo modules export expected functions
 * and the module structure is correct.
 */
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'

const REPOS_DIR = join(__dirname, '..', 'server', 'repos')

describe('Repository layer', () => {
  const repoFiles = readdirSync(REPOS_DIR).filter(f => f.endsWith('.js'))

  it('has the expected set of repo modules', () => {
    const names = repoFiles.map(f => f.replace('.js', '')).sort()
    expect(names).toEqual([
      'agentConfigRepo',
      'attemptRepo',
      'auditRepo',
      'authorityRulesRepo',
      'briefRepo',
      'canvasRepo',
      'chatSettingsRepo',
      'deliverableRepo',
      'ideaRepo',
      'impactRepo',
      'osArtifactRepo',
      'osAttemptRepo',
      'osBindingRepo',
      'osContractRepo',
      'osDefinitionRepo',
      'osValidationResultRepo',
      'osWorkflowReviewRepo',
      'pipelineRepo',
      'projectRepo',
      'proposalRepo',
      'reviewRepo',
      'scanProfileRepo',
      'scanRunRepo',
      'sessionRepo',
      'stageSettingsRepo',
      'taskRepo',
      'validationReportRepo',
    ])
  })

  it('every repo imports getDb from db/sqlite.js', () => {
    for (const file of repoFiles) {
      const src = readFileSync(join(REPOS_DIR, file), 'utf8')
      expect(src).toContain("from '../db/sqlite.js'")
    }
  })

  it('every repo has a JSDoc module header', () => {
    for (const file of repoFiles) {
      const src = readFileSync(join(REPOS_DIR, file), 'utf8')
      expect(src).toMatch(/@module/)
    }
  })

  it('projectRepo exports core CRUD functions', () => {
    const src = readFileSync(join(REPOS_DIR, 'projectRepo.js'), 'utf8')
    for (const fn of ['findById', 'findPathById', 'create', 'updateFields', 'deleteById', 'listAll']) {
      expect(src).toContain(`export function ${fn}(`)
    }
  })

  it('taskRepo exports core CRUD functions', () => {
    const src = readFileSync(join(REPOS_DIR, 'taskRepo.js'), 'utf8')
    for (const fn of ['findById', 'findByProjectId', 'create', 'updateStatus', 'markDone', 'deleteById']) {
      expect(src).toContain(`export function ${fn}(`)
    }
  })

  it('briefRepo exports core CRUD functions', () => {
    const src = readFileSync(join(REPOS_DIR, 'briefRepo.js'), 'utf8')
    for (const fn of ['findById', 'findLatestByProjectId', 'findLatestByIdeaId', 'create', 'approve', 'deleteById']) {
      expect(src).toContain(`export function ${fn}(`)
    }
  })

  it('auditRepo exports logAudit', () => {
    const src = readFileSync(join(REPOS_DIR, 'auditRepo.js'), 'utf8')
    expect(src).toContain('export function logAudit(')
    expect(src).toContain("from 'node:crypto'")
  })

  it('pipelineRepo exports lifecycle functions', () => {
    const src = readFileSync(join(REPOS_DIR, 'pipelineRepo.js'), 'utf8')
    for (const fn of ['findRunningByProjectId', 'pause', 'setError', 'cancel', 'complete']) {
      expect(src).toContain(`export function ${fn}(`)
    }
  })

  it('attemptRepo exports CRUD and aggregation functions', () => {
    const src = readFileSync(join(REPOS_DIR, 'attemptRepo.js'), 'utf8')
    for (const fn of ['findByTaskId', 'create', 'updateCompletion', 'getCumulativeUsage', 'deleteByTaskId']) {
      expect(src).toContain(`export function ${fn}(`)
    }
  })

  it('sessionRepo exports session and message functions', () => {
    const src = readFileSync(join(REPOS_DIR, 'sessionRepo.js'), 'utf8')
    for (const fn of ['findById', 'createSession', 'deleteSession', 'addMessage', 'findMessagesBySession']) {
      expect(src).toContain(`export function ${fn}(`)
    }
  })

  it('canvasRepo exports both ideas and project canvas functions', () => {
    const src = readFileSync(join(REPOS_DIR, 'canvasRepo.js'), 'utf8')
    // Ideas Lab
    expect(src).toContain('export function findByIdeaId(')
    expect(src).toContain('export function createCanvasItem(')
    // Project Chat
    expect(src).toContain('export function findByProjectId(')
    expect(src).toContain('export function createProjectCanvasItem(')
  })

  it('every repo function accepts optional db parameter for transactions', () => {
    for (const file of repoFiles) {
      const src = readFileSync(join(REPOS_DIR, file), 'utf8')
      const exportedFns = src.match(/export function \w+\([^)]*\)/g) || []
      for (const sig of exportedFns) {
        expect(sig).toContain('db = getDb()')
      }
    }
  })

  it('services migrated away from raw SQL for core project queries', () => {
    const briefSvc = readFileSync(join(__dirname, '..', 'server', 'services', 'briefService.js'), 'utf8')
    expect(briefSvc).not.toContain("from '../db/sqlite.js'")

    const dashSvc = readFileSync(join(__dirname, '..', 'server', 'services', 'dashboardService.js'), 'utf8')
    expect(dashSvc).not.toContain("from '../db/sqlite.js'")

    const indexSvc = readFileSync(join(__dirname, '..', 'server', 'services', 'indexService.js'), 'utf8')
    expect(indexSvc).not.toContain("from '../db/sqlite.js'")
  })
})
