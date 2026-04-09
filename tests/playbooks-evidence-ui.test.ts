/**
 * Source-reading tests for the Phase 4.2 Evidence + Validation tabs.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')

function read(rel: string) {
  return readFileSync(join(ROOT, rel), 'utf8')
}

// ─── Service layer extension ───────────────────────────────────────────────

describe('OsDefinitionService — evidence layer', () => {
  const src = read('src/services/OsDefinitionService.ts')

  it('exports the new evidence-layer functions', () => {
    for (const fn of [
      'listAttempts',
      'getAttemptDetail',
      'getDefinitionAttempts',
      'getDefinitionValidationSummary',
      'getArtifactDetail',
      'getValidationResultDetail',
    ]) {
      expect(src).toContain(`export function ${fn}(`)
    }
  })

  it('exports typed shapes for the evidence layer', () => {
    for (const t of [
      'OsAttemptStatus',
      'OsEngineType',
      'OsArtifactType',
      'OsValidationStatus',
      'OsDriftClassification',
      'OsAttemptSummary',
      'OsAttemptForDefinition',
      'OsArtifactSummary',
      'OsValidationResult',
      'OsAttemptDetail',
      'OsValidationSummary',
      'OsAttemptListFilters',
    ]) {
      const re = new RegExp(`export (interface|type) ${t}\\b`)
      expect(src, `OsDefinitionService should export ${t}`).toMatch(re)
    }
  })

  it('targets the spec-compliant evidence routes', () => {
    expect(src).toContain('/os/attempts')
    expect(src).toContain('/os/definitions/${encodeURIComponent(id)}/attempts')
    expect(src).toContain('/os/definitions/${encodeURIComponent(id)}/validation-summary')
    expect(src).toContain('/os/artifacts/')
    expect(src).toContain('/os/validation-results/')
  })
})

// ─── EvidenceTab ───────────────────────────────────────────────────────────

describe('EvidenceTab', () => {
  const src = read('src/features/playbooks/tabs/EvidenceTab.tsx')

  it('uses react-query against getDefinitionAttempts with definitionId + filters', () => {
    expect(src).toContain('useQuery')
    expect(src).toContain('getDefinitionAttempts')
    expect(src).toContain("queryKey: ['os-definition-attempts', definitionId, filters]")
  })

  it('exposes engine + status + since + until filters', () => {
    expect(src).toContain('ENGINE_OPTIONS')
    expect(src).toContain('STATUS_OPTIONS')
    expect(src).toContain('setSince')
    expect(src).toContain('setUntil')
  })

  it('renders AttemptRow per result', () => {
    expect(src).toContain('AttemptRow')
    expect(src).toContain('attempts.map')
  })

  it('shows an empty state when no attempts are linked', () => {
    expect(src).toContain('No attempts linked to this definition yet')
  })

  it('does not import any mutating helper', () => {
    for (const fn of [
      'createDefinition(', 'publishVersion(', 'updateDraft(', 'archiveDefinition(',
    ]) {
      expect(src).not.toContain(fn)
    }
  })
})

// ─── ValidationTab ─────────────────────────────────────────────────────────

describe('ValidationTab', () => {
  const src = read('src/features/playbooks/tabs/ValidationTab.tsx')

  it('uses react-query against getDefinitionValidationSummary', () => {
    expect(src).toContain('useQuery')
    expect(src).toContain('getDefinitionValidationSummary')
  })

  it('renders ValidationSummaryChart and DriftClassificationBadge', () => {
    expect(src).toContain('ValidationSummaryChart')
    expect(src).toContain('DriftClassificationBadge')
  })

  it('lists every drift classification in display order', () => {
    expect(src).toContain('execution_issue')
    expect(src).toContain('playbook_gap')
    expect(src).toContain('validation_gap')
    expect(src).toContain('prompt_gap')
    expect(src).toContain('infra_issue')
    expect(src).toContain('CLASSIFICATION_ORDER')
  })

  it('renders a recent failures list', () => {
    expect(src).toContain('recent_failures')
    expect(src).toContain('Recent failures')
  })
})

// ─── DetailPage wiring ─────────────────────────────────────────────────────

describe('DefinitionDetailPage wiring', () => {
  const src = read('src/features/playbooks/DefinitionDetailPage.tsx')

  it('imports both new tab components', () => {
    expect(src).toContain("import { EvidenceTab }")
    expect(src).toContain("import { ValidationTab }")
  })

  it('registers Evidence and Validation TabsTriggers and TabsContent', () => {
    expect(src).toContain('TabsTrigger value="evidence"')
    expect(src).toContain('TabsTrigger value="validation"')
    expect(src).toContain('<EvidenceTab definitionId={definition.id} />')
    expect(src).toContain('<ValidationTab definitionId={definition.id} />')
  })
})

// ─── Files exist ───────────────────────────────────────────────────────────

describe('files', () => {
  it('all expected new files are present', () => {
    const files = [
      'src/features/playbooks/tabs/EvidenceTab.tsx',
      'src/features/playbooks/tabs/ValidationTab.tsx',
      'src/features/playbooks/components/AttemptRow.tsx',
      'src/features/playbooks/components/DriftClassificationBadge.tsx',
      'src/features/playbooks/components/ValidationSummaryChart.tsx',
    ]
    for (const f of files) {
      expect(existsSync(join(ROOT, f)), `${f} should exist`).toBe(true)
    }
  })
})
