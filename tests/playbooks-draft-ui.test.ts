/**
 * Source-reading tests for the Phase 4.3 draft editing + diff + publish flow
 * and binding CRUD on the BindingsTab.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')

function read(rel: string) {
  return readFileSync(join(ROOT, rel), 'utf8')
}

// ─── Service mutation surface ──────────────────────────────────────────────

describe('OsDefinitionService — mutation endpoints', () => {
  const src = read('src/services/OsDefinitionService.ts')

  it('exports the new mutation functions', () => {
    for (const fn of [
      'createDraftVersion',
      'updateDraftVersion',
      'publishDraftVersion',
      'archiveDefinition',
      'getVersionDiff',
      'createBinding',
      'updateBinding',
      'deleteBinding',
    ]) {
      expect(src).toContain(`export function ${fn}(`)
    }
  })

  it('exports the typed input shapes', () => {
    for (const t of [
      'CreateDraftInput',
      'UpdateDraftInput',
      'PublishVersionInput',
      'CreateBindingInput',
      'UpdateBindingInput',
      'DiffOp',
      'DiffPayload',
    ]) {
      const re = new RegExp(`export interface ${t}\\b`)
      expect(src).toMatch(re)
    }
  })

  it('uses the correct HTTP methods + paths per 10-api-surface.md', () => {
    expect(src).toContain('/versions`, {')
    expect(src).toContain('/os/definition-versions/${encodeURIComponent(versionId)}`, {')
    expect(src).toContain('/publish`, {')
    expect(src).toContain('/archive`, {')
    expect(src).toContain('diff?against=')
    expect(src).toContain('/bindings`, {')
    expect(src).toContain('/os/bindings/${encodeURIComponent(bindingId)}`, {')
    expect(src).toContain("method: 'POST'")
    expect(src).toContain("method: 'PATCH'")
    expect(src).toContain("method: 'DELETE'")
  })
})

// ─── DraftEditorPanel ──────────────────────────────────────────────────────

describe('DraftEditorPanel', () => {
  const src = read('src/features/playbooks/components/DraftEditorPanel.tsx')

  it('uses createDraftVersion / updateDraftVersion / publishDraftVersion', () => {
    expect(src).toContain('createDraftVersion')
    expect(src).toContain('updateDraftVersion')
    expect(src).toContain('publishDraftVersion')
  })

  it('passes expected_current_version_id to the publish call (stale-publish protection)', () => {
    expect(src).toContain('expected_current_version_id: definition.current_version_id')
  })

  it('renders ContentEditor and (conditionally) VersionDiffViewer', () => {
    expect(src).toContain('ContentEditor')
    expect(src).toContain('VersionDiffViewer')
    expect(src).toContain('showDiff')
  })

  it('opens a ConfirmDialog before publishing', () => {
    expect(src).toContain('ConfirmDialog')
    expect(src).toContain('showPublishConfirm')
  })

  it('exposes a dirty/unsaved-changes indicator', () => {
    expect(src).toContain('unsaved changes')
    expect(src).toContain('dirty')
  })

  it('does not auto-save (save is gated on explicit click)', () => {
    expect(src).not.toMatch(/setInterval|setTimeout.*save/i)
    expect(src).toContain('handleSave')
  })

  it('disables Publish while there are unsaved changes', () => {
    expect(src).toContain('disabled={dirty || publishMutation.isPending}')
  })

  it('intercepts Close with a discard confirmation when the buffer is dirty', () => {
    expect(src).toContain('handleClose')
    expect(src).toContain('showDiscardConfirm')
    expect(src).toContain('Discard unsaved changes?')
    // The Close button must call handleClose, NOT onDiscard directly,
    // so the dirty check is enforced.
    expect(src).toMatch(/onClick=\{handleClose\}/)
    expect(src).not.toMatch(/Button[^>]*onClick=\{onDiscard\}/)
  })

  it('uses the danger variant for the discard confirm dialog', () => {
    expect(src).toMatch(/showDiscardConfirm[\s\S]*?confirmVariant="danger"/)
  })
})

// ─── ContentEditor ─────────────────────────────────────────────────────────

describe('ContentEditor', () => {
  const src = read('src/features/playbooks/components/ContentEditor.tsx')

  it('renders a textarea bound to value/onChange', () => {
    expect(src).toContain('textarea')
    expect(src).toContain('value={value}')
    expect(src).toContain('onChange(e.target.value)')
  })

  it('surfaces JSON parse errors inline when format=json', () => {
    expect(src).toContain('JSON.parse(value)')
    expect(src).toContain('jsonError')
    expect(src).toContain('content-editor-json-error')
  })

  it('exposes a Format JSON affordance for JSON content', () => {
    expect(src).toContain('Format JSON')
    expect(src).toContain('JSON.stringify(JSON.parse(value), null, 2)')
  })
})

// ─── VersionDiffViewer ─────────────────────────────────────────────────────

describe('VersionDiffViewer', () => {
  const src = read('src/features/playbooks/components/VersionDiffViewer.tsx')

  it('renders unchanged / added / removed lines with kind-based classes', () => {
    expect(src).toContain('unchanged')
    expect(src).toContain('added')
    expect(src).toContain('removed')
    expect(src).toContain('KIND_CLASS')
    expect(src).toContain('KIND_PREFIX')
  })

  it('shows a "No changes" badge when same=true', () => {
    expect(src).toContain('No changes')
    expect(src).toContain('diff.same')
  })

  it('shows the +X / −Y summary header', () => {
    expect(src).toContain('summary.added')
    expect(src).toContain('summary.removed')
  })
})

// ─── BindingForm ───────────────────────────────────────────────────────────

describe('BindingForm', () => {
  const src = read('src/features/playbooks/components/BindingForm.tsx')

  it('controls all six scope dimensions plus binding_type and priority', () => {
    for (const dim of [
      'binding_type', 'department_id', 'stage', 'task_type',
      'runtime_type', 'engine_type', 'project_id', 'priority',
    ]) {
      expect(src).toContain(dim)
    }
  })

  it('lists all seven binding_type options', () => {
    for (const t of [
      'task_execution', 'project_chat', 'ideas_lab', 'market_validation',
      'gate', 'manual_work', 'qa',
    ]) {
      expect(src).toContain(t)
    }
  })
})

// ─── BindingsTab CRUD ──────────────────────────────────────────────────────

describe('BindingsTab CRUD wiring', () => {
  const src = read('src/features/playbooks/tabs/BindingsTab.tsx')

  it('uses createBinding / updateBinding / deleteBinding mutations', () => {
    expect(src).toContain('createBinding')
    expect(src).toContain('updateBinding')
    expect(src).toContain('deleteBinding')
    expect(src).toContain('useMutation')
  })

  it('renders the BindingForm inside FormDialog for create + edit', () => {
    expect(src).toContain('FormDialog')
    expect(src).toContain('BindingForm')
    expect(src).toContain('Add binding')
    expect(src).toContain('Edit binding')
  })

  it('confirms before deleting via ConfirmDialog with danger variant', () => {
    expect(src).toContain('ConfirmDialog')
    expect(src).toContain("confirmVariant=\"danger\"")
    expect(src).toContain('Delete binding?')
  })

  it('invalidates the bindings + detail queries on mutation success', () => {
    expect(src).toContain("queryKey: ['os-definition-bindings'")
    expect(src).toContain("queryKey: ['os-definition-detail'")
  })
})

// ─── OverviewTab Edit affordance ───────────────────────────────────────────

describe('OverviewTab edit wiring', () => {
  const src = read('src/features/playbooks/tabs/OverviewTab.tsx')

  it('imports DraftEditorPanel and renders an Edit button', () => {
    expect(src).toContain('DraftEditorPanel')
    expect(src).toContain('overview-edit-button')
  })

  it('disables the Edit button for archived definitions', () => {
    expect(src).toContain("definition.status === 'archived'")
    expect(src).toContain('archived')
    expect(src).toContain("Archived definitions cannot be edited")
  })
})

// ─── Files exist ───────────────────────────────────────────────────────────

describe('files', () => {
  it('all expected new files are present', () => {
    const files = [
      'src/features/playbooks/components/ContentEditor.tsx',
      'src/features/playbooks/components/VersionDiffViewer.tsx',
      'src/features/playbooks/components/BindingForm.tsx',
      'src/features/playbooks/components/DraftEditorPanel.tsx',
    ]
    for (const f of files) {
      expect(existsSync(join(ROOT, f)), `${f} should exist`).toBe(true)
    }
  })
})
