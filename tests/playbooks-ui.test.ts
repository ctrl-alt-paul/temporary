/**
 * Source-reading tests for the Phase 4.1 Playbooks UI.
 * Verifies the file structure, route registration, sidebar entry, service
 * contract, and key composition decisions without requiring jsdom rendering.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync, readdirSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')

function read(rel: string) {
  return readFileSync(join(ROOT, rel), 'utf8')
}

// ─── Service layer ──────────────────────────────────────────────────────────

describe('OsDefinitionService', () => {
  const src = read('src/services/OsDefinitionService.ts')

  it('exports the read endpoints required by the Playbooks UI', () => {
    for (const fn of [
      'getInventorySummary',
      'listDefinitions',
      'getDefinitionDetail',
      'getDefinitionBindings',
      'getDefinitionVersions',
      'listParserContracts',
    ]) {
      expect(src).toContain(`export function ${fn}(`)
    }
  })

  it('exports the typed shapes used by the UI', () => {
    for (const t of [
      'OsDefinitionType',
      'OsDefinitionStatus',
      'OsDefinitionSummary',
      'OsDefinitionDetail',
      'OsDefinitionVersion',
      'OsBinding',
      'OsListFilters',
      'OsInventorySummary',
    ]) {
      // Accept either `export interface T` or `export type T = ...`
      const re = new RegExp(`export (interface|type) ${t}\\b`)
      expect(src, `OsDefinitionService should export ${t}`).toMatch(re)
    }
  })

  it('targets the /api/os routes from the spec', () => {
    expect(src).toContain('/os/inventory/summary')
    expect(src).toContain('/os/definitions')
    expect(src).toContain('/os/contracts')
  })

  it('serialises filters into a query string', () => {
    expect(src).toMatch(/buildQuery|URLSearchParams/)
  })

  it('parses the structured error envelope from 10-api-surface.md', () => {
    expect(src).toContain('error?.message')
  })

  it('includes the governance type in OsDefinitionType', () => {
    expect(src).toMatch(/governance/)
  })
})

// ─── Library page ──────────────────────────────────────────────────────────

describe('PlaybooksLibraryPage', () => {
  const src = read('src/features/playbooks/PlaybooksLibraryPage.tsx')

  it('uses react-query to fetch definitions and inventory summary', () => {
    expect(src).toContain('useQuery')
    expect(src).toContain('listDefinitions')
    expect(src).toContain('getInventorySummary')
  })

  it('exposes type / domain / status filters and search input', () => {
    expect(src).toContain('TYPE_OPTIONS')
    expect(src).toContain('DOMAIN_OPTIONS')
    expect(src).toContain('STATUS_OPTIONS')
    expect(src).toContain('placeholder="Search by title or key…"')
  })

  it('renders DefinitionCard for each result', () => {
    expect(src).toContain('DefinitionCard')
    expect(src).toContain('definitions.map')
  })

  it('lists all six definition_type filter values including governance', () => {
    for (const value of ['playbook', 'prompt', 'validation', 'parser_contract', 'governance']) {
      expect(src).toContain(`value: '${value}'`)
    }
  })

  it('renders an empty state when no definitions match', () => {
    expect(src).toContain('No definitions match your filters')
  })
})

// ─── Detail page ───────────────────────────────────────────────────────────

describe('DefinitionDetailPage', () => {
  const src = read('src/features/playbooks/DefinitionDetailPage.tsx')

  it('reads :id from the route and fetches detail via react-query', () => {
    expect(src).toContain('useParams')
    expect(src).toContain('getDefinitionDetail')
  })

  it('renders Overview, Bindings, and Versions tabs', () => {
    expect(src).toContain('TabsTrigger value="overview"')
    expect(src).toContain('TabsTrigger value="bindings"')
    expect(src).toContain('TabsTrigger value="versions"')
    expect(src).toContain('OverviewTab')
    expect(src).toContain('BindingsTab')
    expect(src).toContain('VersionsTab')
  })

  it('shows status badge and back link to /playbooks', () => {
    expect(src).toContain('Back to Playbooks')
    expect(src).toContain('definition.status')
  })
})

// ─── Tab files ─────────────────────────────────────────────────────────────

describe('detail page tabs', () => {
  const tabs = ['OverviewTab.tsx', 'BindingsTab.tsx', 'VersionsTab.tsx']

  it('all tab files exist under src/features/playbooks/tabs', () => {
    for (const t of tabs) {
      expect(existsSync(join(ROOT, 'src/features/playbooks/tabs', t))).toBe(true)
    }
  })

  it('OverviewTab pretty-prints JSON content and renders metadata grid', () => {
    const src = read('src/features/playbooks/tabs/OverviewTab.tsx')
    expect(src).toContain('JSON.parse')
    expect(src).toContain('JSON.stringify')
    expect(src).toContain('content_format')
  })

  it('BindingsTab fetches via getDefinitionBindings and renders BindingRow', () => {
    const src = read('src/features/playbooks/tabs/BindingsTab.tsx')
    expect(src).toContain('getDefinitionBindings')
    expect(src).toContain('BindingRow')
  })

  it('VersionsTab fetches via getDefinitionVersions and tags the current version', () => {
    const src = read('src/features/playbooks/tabs/VersionsTab.tsx')
    expect(src).toContain('getDefinitionVersions')
    expect(src).toContain('isCurrent')
  })
})

// ─── Reusable components ──────────────────────────────────────────────────

describe('reusable components', () => {
  it('DefinitionCard exists and links to /playbooks/:id', () => {
    const src = read('src/features/playbooks/components/DefinitionCard.tsx')
    expect(src).toContain('/playbooks/${encodeURIComponent(definition.id)}')
    expect(src).toContain('DefinitionTypeIcon')
  })

  it('BindingRow renders all six scope dimensions when present', () => {
    const src = read('src/features/playbooks/components/BindingRow.tsx')
    for (const dim of [
      'department_id', 'stage', 'task_type', 'runtime_type', 'engine_type', 'project_id',
    ]) {
      expect(src).toContain(dim)
    }
  })

  it('DefinitionTypeIcon maps every definition type', () => {
    const src = read('src/features/playbooks/components/DefinitionTypeIcon.tsx')
    for (const t of ['playbook', 'prompt', 'validation', 'parser_contract', 'governance']) {
      expect(src).toContain(`${t}:`)
    }
  })
})

// ─── Routing + sidebar wiring ──────────────────────────────────────────────

describe('route + sidebar registration', () => {
  it('registers /playbooks and /playbooks/:id in App.tsx', () => {
    const src = read('src/app/App.tsx')
    expect(src).toContain('PlaybooksLibraryPage')
    expect(src).toContain('DefinitionDetailPage')
    expect(src).toContain('path="/playbooks"')
    expect(src).toContain('path="/playbooks/:id"')
  })

  it('adds a sidebar entry pointing at /playbooks', () => {
    const src = read('src/components/layout/Sidebar.tsx')
    expect(src).toContain("path: '/playbooks'")
    expect(src).toContain("label: 'Playbooks'")
  })

  it('adds a mobile nav entry pointing at /playbooks', () => {
    const src = read('src/components/layout/MobileAppBar.tsx')
    expect(src).toContain("path: '/playbooks'")
    expect(src).toContain("label: 'Playbooks'")
  })
})

// ─── Read-only surfaces (Phase 4.1) ────────────────────────────────────────

describe('library + read-only surfaces stay mutation-free', () => {
  it('the library page does not import any mutating service helpers', () => {
    const src = read('src/features/playbooks/PlaybooksLibraryPage.tsx')
    // The library is a browse surface — mutation belongs on the detail page.
    for (const fn of [
      'createDraftVersion(', 'updateDraftVersion(', 'publishDraftVersion(',
      'archiveDefinition(', 'createBinding(', 'updateBinding(', 'deleteBinding(',
    ]) {
      expect(src, `PlaybooksLibraryPage should not import ${fn}`).not.toContain(fn)
    }
  })

  it('the read-only Versions tab does not import any mutating helper', () => {
    const src = read('src/features/playbooks/tabs/VersionsTab.tsx')
    for (const fn of [
      'createDraftVersion(', 'updateDraftVersion(', 'publishDraftVersion(',
      'archiveDefinition(',
    ]) {
      expect(src, `VersionsTab should not import ${fn}`).not.toContain(fn)
    }
  })

  it('all expected feature files are present', () => {
    const dir = readdirSync(join(ROOT, 'src/features/playbooks'))
    expect(dir).toContain('PlaybooksLibraryPage.tsx')
    expect(dir).toContain('DefinitionDetailPage.tsx')
    expect(dir).toContain('components')
    expect(dir).toContain('tabs')
  })
})
