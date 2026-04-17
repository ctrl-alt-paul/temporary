# Phase E §13 — Dex Guide Maintenance

**Status:** Draft (2026-04-17)
**Scope:** Move `DexGuidePanel.tsx`'s inline prompt-example data into an editable OS definition. Establish a rule: every Phase E sub-doc that adds a new prompt or tool MUST register its Guide entry. Add a "coming soon" badge for examples whose tools aren't yet registered. Keeps the Guide perpetually in sync with Dex's actual capabilities.

---

## 1. Current state

`src/features/dex/components/DexGuidePanel.tsx` (~450 lines) has inline TypeScript constants for `CATEGORIES: GuideCategory[]`. Each category contains `GuideExample[]` with `{prompt, what[], where[], mode, tip?}`.

Editing requires a code change + redeploy. Content falls out of sync with Dex's actual behaviour as features ship.

## 2. Target state

- Guide content in an `os_definitions` row (kind=`dex_guide`).
- Component fetches at mount; renders same UI.
- CEO can edit from `/settings/os-definitions` — changes visible on next Guide open.
- Each example has a `requires_tools: string[]` field; examples whose tools aren't in the toolbelt show a "coming soon" badge.
- Every Phase E sub-doc that introduces a new tool adds its Guide examples as part of the feature PR.

## 3. Schema

### 3.1 OS definition body (stored on the version row)

Guide content is a JSON document (not markdown) but `os_definition_versions.body_md` is a TEXT column — fine to store JSON in there, or add a `body_json TEXT` column if the distinction matters (implementation choice; recommend storing as JSON string in `body_md` to avoid schema change).

```json
{
  "categories": [
    {
      "id": "getting-started",
      "title": "Getting Started",
      "icon": "MessageSquare",
      "color": "text-accent-cyan",
      "description": "Ask Dex about your projects — status, tasks, progress",
      "examples": [
        {
          "prompt": "How's project X doing?",
          "what": ["Reads the project snapshot", "Summarises in a few lines"],
          "where": [{ "icon": "💬", "label": "Chat response" }],
          "mode": "Any mode",
          "requires_tools": ["get_project_snapshot"],
          "tip": null
        }
      ]
    }
  ]
}
```

### 3.2 Seed record

Matches actual `os_definitions` + `os_definition_versions` schema (see §06 §4.1). Migration 077:

```sql
INSERT INTO os_definitions (id, definition_type, key, title, owner_domain, status, current_version_id, created_at, updated_at)
VALUES (
  'os-def-dex-guide-v1',
  'dex_guide',
  'global',
  'Dex HQ Guide',
  'dex',
  'published',
  'os-ver-dex-guide-v1',
  datetime('now'), datetime('now')
);

INSERT INTO os_definition_versions (id, definition_id, version_number, body_md, created_at)
VALUES ('os-ver-dex-guide-v1', 'os-def-dex-guide-v1', 1, '<json-string of guide body>', datetime('now'));
```

Phase E's OS-definition additions join 71 existing rows (mostly `definition_type='playbook'` from Phase B) — the table is already actively used; Phase E extends it rather than introducing it.

### 3.3 API

- `GET /api/os-definitions/dex_guide/active` → returns current active body JSON (resolves `current_version_id` → `os_definition_versions.body_md`).
- `PUT /api/os-definitions/dex_guide/:id` → inserts a new `os_definition_versions` row and flips the definition's `current_version_id` to the new one.

## 4. Frontend refactor

```tsx
// DexGuidePanel.tsx
export default function DexGuidePanel() {
  const { data: guide, isLoading } = useQuery({
    queryKey: ['os-definitions', 'dex_guide'],
    queryFn: () => GuideService.fetchActive(),
    staleTime: 5 * 60_000,
  })
  const { data: registeredTools } = useQuery({
    queryKey: ['dex-tools'],
    queryFn: () => DexService.listTools(),
    staleTime: 60_000,
  })
  
  if (isLoading) return <Skeleton />
  return <GuideView categories={guide.categories} registeredTools={registeredTools} />
}
```

`GuideView` iterates categories + examples; for each example checks `every(requires_tools, (t) => registeredTools.has(t))`:

- All present → rendered normally.
- One or more missing → greyed card with "Coming soon" badge + tooltip listing the missing tools.

## 5. Rules for sub-docs (contributor-facing)

Every Phase E sub-doc that introduces a new tool or a new supported prompt MUST:

1. Include a **"Dex Guide entries"** section listing the examples it adds (prompt, what, where, mode, requires_tools).
2. Migration 077's Guide seed JSON is updated in the same PR.
3. Acceptance check: the Phase E sub-doc cannot be marked done without its Guide entries live.

This is enforced by convention; reviewer checks migration JSON matches doc's Guide-entries list.

## 6. Phase E Guide categories (final structure)

Consolidated category list after Phase E. (Categories are ordered top-to-bottom as CEO sees them.)

| Category | Icon | Covers |
|---|---|---|
| **Getting Started** | MessageSquare | Status, snapshot, overnight, "what do we know" |
| **Running Work** | Rocket | Complete project, start, finish stage, pipeline control |
| **Scheduling** | Calendar | Start-at, plan-over-window, overnight, credits-reset, deadline, time-block |
| **Engine & Tier** | Brain | Pin engine/model, cheap path, fast path, tradeoff, tier floor queries |
| **Review, Research, Proposals** | Eye | Review project, PS audit, research, validate, merge, ask-Dex |
| **Health & Feasibility** | BarChart3 | Can-we-finish, what's-blocking, ready-to-ship, cost summary |
| **Governance** | Shield | Approvals prep, authority rules, force overrides, pause/resume |
| **Safety** | Zap | STOP, emergency pause, quality-floor override |

Each category gets ~5–8 examples. Total ~40–50 examples at Phase E ship.

## 7. "Coming soon" handling

For examples in the Guide whose tools aren't yet present (e.g., Phase F reviewer features): render with:

- Greyed-out card (opacity 50%)
- "Coming soon" badge top-right
- Tooltip: "Requires tools not yet in this build: `<tool_list>`"
- Clicking the card copies the prompt (as a placeholder for future use) but disables the "Insert into chat" button

Lets CEO preview the trajectory; no broken prompts.

## 8. Edit UI (CEO)

`/settings/os-definitions` (new page — small).

- List active definitions (`dex_guide`, `engineering_constraints`, others).
- Click to open a side-panel editor: JSON schema-validated textarea (with preview) OR a light structured editor.
- Save → new version created, active flag flipped.
- Version history accessible via "History" tab on the side panel.

Not fancy; functional. CEO rarely edits.

## 9. Dex can read the Guide too

Dex's `readTools.js` gains `get_dex_guide()` returning the active body. When CEO asks *"what can you do for me?"*, Dex can summarise from the Guide rather than hallucinating capabilities.

## 10. Migration / rollout

- **077** — `os_definitions` row seeded with Phase E Guide content (all 40–50 examples across 8 categories).
- Component switches from inline to API-driven in the same PR as migration.
- Regression risk: low (static data move). Mitigation: keep inline as fallback if API fetch fails.

## 11. Acceptance checks

Phase E §13 is done when:

1. `os_definitions` has active `dex_guide:v1` row with all Phase E examples.
2. DexGuidePanel fetches from API; no inline constants left in component.
3. "Coming soon" badges render on examples with missing tools.
4. CEO can edit from `/settings/os-definitions` and see changes on next Guide open.
5. Dex's readTools includes `get_dex_guide` and Dex uses it when asked about capabilities.
6. Every Phase E sub-doc that introduced a new tool/prompt has corresponding Guide entries in the seed.

## 12. Resolved decisions

- **Guide as OS definition** — editable, versioned.
- **"Coming soon" is first-class** — examples stay, tools light up as they ship.
- **Each sub-doc owns its Guide entries** — contributor rule, reviewer-enforced.
- **Dex can read the Guide** — self-aware capability answers.

_Last updated: 2026-04-17_
