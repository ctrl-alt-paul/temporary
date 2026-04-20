# Slice 03 — Dex Guide maintenance (§13)

**Status:** pending
**Depends on:** slice 2 (the specialist-prompt-storage decision from slice 2's open-questions may interact with this slice's storage pattern)
**Estimated size:** medium (1 day)

## 1. MUST READ FIRST

- `docs/dex/phase-e/13-dex-guide-maintenance.md` — full spec. Read all of it.
- `docs/dex/phase-e/06-coding-standards.md` §4.1 — `os_definitions` + `os_definition_versions` schema (the storage pattern this slice uses).
- `docs/agent-references/ps-workflows-os.md` — OS definition workflow conventions.
- `docs/agent-references/coding-standards.md`.

## 2. Opening prompt

> Slice 3 on branch `phase-e-dex-intelligence`.
> Read `docs/dex/phase-e/slice-03-dex-guide.md` in full, then read
> `docs/dex/phase-e/13-dex-guide-maintenance.md` end-to-end.
> Verify branch + service state. Before writing code, confirm: (a) the current
> `DexGuidePanel.tsx` inline constant shape, (b) the actual `os_definitions`
> column names (SPEC CALLS THEM `kind` BUT THE REAL COLUMN IS
> `definition_type` — see §8), (c) what `definition_type` values already
> exist in the DB.

## 3. Mistakes we made last time — don't repeat

N/A — first slice of this area.

General discipline reminder: the spec is authoritative, but when the spec says "add `kind='dex_guide'` to `os_definitions`" and the actual schema has no `kind` column, **don't silently substitute**. Use the correct column name (`definition_type`), update the spec to match in the same PR, and flag the correction at the top of your commit.

## 4. What's shipped (context)

- Nothing in this area. `DexGuidePanel.tsx` is 658 lines of hardcoded TSX constants as of `220f6e4`.

## 5. What this slice ships — acceptance criteria

- [ ] New migration (next free number — check `ls server/db/migrations/ | tail -1` first). Seeds an `os_definitions` row with `definition_type='dex_guide'`, `key='dex_guide'`, `title='Dex Guide'`, plus a first `os_definition_versions` row whose `body_md` is the JSON-stringified current `DexGuidePanel.tsx` content.
- [ ] Migration script extracts the existing TSX constant (the `CATEGORIES` array) programmatically — do NOT hand-port. Use a one-shot node script committed to `scripts/` that reads the TSX, extracts the constant, writes the JSON. Check the output into the migration SQL.
- [ ] `DexGuidePanel.tsx` refactored to fetch the guide from an API endpoint at mount + render the same UI. Inline constants removed.
- [ ] New route `GET /api/dex/guide` returns the current published version's body parsed as JSON.
- [ ] Every guide example gets a `requires_tools: string[]` field. The UI renders a "coming soon" badge on an example when at least one of its `requires_tools` entries is NOT present in `GET /api/dex/tools`. **Research first:** `grep -rn "registerTool\|TOOL_NAMES" server/services/dex/toolRegistry/` for the canonical tool name list.
- [ ] CEO can edit the guide via the existing OS-definition editor. Verified 2026-04-18: the editor lives under `src/features/playbooks/PlaybooksLibraryPage.tsx` (NOT a `/settings/os-definitions` route). Confirm it handles `definition_type='dex_guide'` rows. If the playbook library filters by type, extend the filter or add a dedicated Guide sub-surface.
- [ ] A new rule documented in `docs/dex/phase-e/slice-TEMPLATE.md` (and in SLICE-INDEX.md "Hard rules"): every new slice that adds a tool also updates the guide entry in the same commit.
- [ ] Tests added (see §7).
- [ ] Typecheck clean; service boots clean; guide renders identically after refactor (manual verification required — spec explicitly wants no visible change beyond the "coming soon" badges).
- [ ] CEO confirms: can open `/dex` Guide panel; edit content via `/settings/os-definitions`; see changes next time the panel opens.

## 6. Files you'll touch

### Backend
- `server/db/migrations/0NN_dex_guide_os_definition.sql` (new) — seed the os_definition + initial version.
- `server/routes/dexGuide.js` (new) or extend `server/routes/dexRead.js` — `GET /api/dex/guide` endpoint.
- `server/services/osDefinitionService.js` (if exists — **research first** with `ls server/services/ | grep -i os`) — helper to read current published version body.

### Frontend
- `src/features/dex/components/DexGuidePanel.tsx` — refactor to fetch + render dynamic content. Remove the inline `CATEGORIES` constant. Preserve the exact same rendered UI.

### Scripts
- `scripts/extract-dex-guide-content.mjs` (new, one-shot) — reads the OLD `DexGuidePanel.tsx`, extracts `CATEGORIES`, emits JSON. Its output is pasted into the migration. Commit the script for repeatability.

### Tests
- `tests/dex-guide-route.test.ts` (new) — route returns the seeded JSON shape.
- `tests/dex-guide-coming-soon.test.ts` (new) — given a guide with an example whose `requires_tools` includes an unregistered tool, the API or helper marks it as "coming soon".

## 7. Tests to add

Run individually.

- `tests/dex-guide-route.test.ts`
- `tests/dex-guide-coming-soon.test.ts`

Manual check: open `/dex` Guide panel before + after migration; content should render identically.

## 8. Known gotchas + research-first items

- **Spec vs reality — column naming.** Spec §3.1 uses `kind='dex_guide'` for the os_definitions row. Actual column is `definition_type` (verified 2026-04-18 via `PRAGMA table_info(os_definitions)`). Use the real column. Update the spec inline when you do.
- **Existing editor surface (verified 2026-04-18):** `src/features/playbooks/PlaybooksLibraryPage.tsx` queries `os-definitions` already. The spec phrase `/settings/os-definitions` is aspirational — the actual route is the playbooks library. Confirm it renders `dex_guide`-type rows; if it filters to playbooks only, extend it.
- **Research first:** existing `definition_type` values in the DB as of 2026-04-18 were `governance`, `parser_contract`, `playbook`, `prompt`, `validation`. `dex_guide` is a new type — confirm the editor accepts arbitrary types (some code paths may switch on a known-set enum).
- **Research first:** check `DexGuidePanel.tsx`'s actual line count (spec says ~450 but the file is 658 as of `220f6e4`). The full extraction touches everything above the render body.
- **Icon names** in the guide JSON (`"icon": "MessageSquare"`) reference `lucide-react` component names. The component must look them up dynamically (e.g., via a map or dynamic import) — hardcoded JSX imports won't work once content is DB-driven. Plan for a small icon registry.
- **Tool name check for "coming soon" badges.** Fetch tool names from the live `GET /api/dex/tools` endpoint at mount or build a server-side check. Don't hardcode the known-tool list in two places.
- **Versioning.** `os_definition_versions` implies edits produce new versions. Confirm the flow: edit → saves new version → `current_version_id` updated. This is already-established OS-definition pattern — follow it.
- **Establish the "every new tool registers a Guide entry" rule** by updating `SLICE-INDEX.md` "Hard rules" section and the `slice-TEMPLATE.md` acceptance criteria boilerplate so every subsequent slice carries this obligation.
