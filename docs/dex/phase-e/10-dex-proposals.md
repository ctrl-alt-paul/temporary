# Phase E §10 — Dex-Driven Proposals

**Status:** Draft (2026-04-17)
**Scope:** Expand Dex's outbound proposal channel. Today 100% of proposals come from external market scans; Dex cannot file proposals from project reviews, PS audits, or research prompts. Extends the `source` convention and the `type` enum, adds `validate_proposal` + `merge_proposals` + `attach_evidence` tools, adds a source filter to the Proposals UI, and defines Dex-initiated autonomous proposal behaviour.

---

## 1. Current state recap

From the Gloworm audit:

- `proposals` table exists; toolbelt has `create_proposal`, `update_proposal`, `approve_proposal`, `reject_proposal`, `shelve_proposal`.
- All 52 rows in DB have `source='open_scan'` (external web scans). Zero from Dex.
- Types: `new_product | market_gap | feature | improvement`. Too narrow for project reviews and PS audits.
- `marketValidationService` validates proposals (with provider/model), writes `validation_id`. But no Dex toolbelt entry for it — CEO can trigger only from UI.
- Proposals UI has tabs (Pending/Approved/Shelved/All). No source filter.

## 2. Source convention (no schema change)

`proposals.source` is `TEXT`. Extend by convention:

| Source | Meaning | Filed by |
|---|---|---|
| `open_scan` (existing) | External market scan output | Scan service |
| `dex_project_review` | Dex reviewed a project and surfaced findings | Dex (chat or autonomous) |
| `dex_ps_audit` | Dex audited PS itself (playbooks, prompts, validators) | Dex |
| `dex_research` | Dex-initiated research (market, dev, competitive) | Dex |
| `ceo_request` | CEO explicitly asked Dex to propose something | Dex (tagged with CEO context) |
| `specialist_surfaced` | A sub-agent flagged something adjacent during a task | Specialist via `create_proposal` |

Today `proposalService.createProposal()` validates `type` and `source` inline (lines 26-29) — no separate `validate()` function or constants. Phase E extends the inline check with explicit `VALID_TYPES` and `VALID_SOURCES` constant arrays at the top of the file; `createProposal` rejects unknown values.

## 3. Type enum extension (migration 075)

Extend `proposals.type`:

```sql
-- SQLite has no enforced enum; validation is in app layer.
-- Added near top of proposalService.js; referenced in createProposal's inline checks:
const VALID_TYPES = [
  'new_product', 'market_gap', 'feature', 'improvement',   // existing
  'ps_improvement',      // PS harness fix (playbook, parser, validator, prompt)
  'project_issue',       // something broken/stuck in a project
  'project_enhancement', // new feature/optimisation for existing project
  'research',            // pure research output
  'refactor',            // code-quality improvement
]

const VALID_SOURCES = [
  'open_scan',
  'dex_project_review', 'dex_ps_audit', 'dex_research',
  'ceo_request', 'specialist_surfaced',
]
```

Routing on approval (existing `approve_proposal` with `destination`):

| Type | Default destination |
|---|---|
| `new_product`, `market_gap`, `research` | ideas_lab |
| `feature`, `project_enhancement`, `project_issue`, `refactor` | project_chat (requires target_project_id) |
| `improvement`, `ps_improvement` | project_chat of mission-control (requires target_project_id=mission-control's id) or ideas_lab fallback |

## 4. New Dex toolbelt tools (migration 077 registry seed)

### 4.1 `validate_proposal`

Invokes existing `marketValidationService.runValidation(entryType, entityId, depth, model)` at `server/services/marketValidationService.js:66`. Returns a validation `reportId` immediately; validation runs async. Completion notification fires when done.

```
name: 'validate_proposal'
capability_group: 'proposal'
danger_zone: false
input: { id, provider?: string, model?: string, depth?: 'shallow'|'standard'|'deep' }
dispatch: async (input) => marketValidationService.runValidation(
  'proposal',
  input.id,
  input.depth ?? 'standard',
  input.model ?? null
  // provider is derived from model in the existing impl;
  // if Phase E needs explicit provider override, extend runValidation signature to accept it
)
```

Defaults: depth='standard', model=null (service picks default). `validation_id` is automatically written to the proposal by `marketValidationService` (existing behaviour at line 178).

### 4.2 `merge_proposals`

Uses existing `merged_into_id` / `merged_from_ids` columns.

```
name: 'merge_proposals'
input: { primary_id, merge_ids: string[], rationale }
dispatch: proposalService.merge(primary_id, merge_ids, rationale)
```

Effect: the primary absorbs evidence/signals from merged; merged rows set `status='merged'` and `merged_into_id=primary_id`.

### 4.3 `split_proposal`

```
name: 'split_proposal'
input: { source_id, derivatives: [{title, summary, type, evidence_json?}], rationale }
dispatch: proposalService.split(source_id, derivatives, rationale)
```

Creates N new proposal rows, each with `merged_from_ids=[source_id]`. Source status → `split`.

### 4.4 `attach_evidence`

```
name: 'attach_evidence'
input: { proposal_id, evidence: { kind: 'url'|'file'|'note'|'audit_ref', value, note? } }
dispatch: proposalService.attachEvidence(proposal_id, evidence)
```

Appends to `evidence_json` array.

### 4.5 `request_ceo_input`

Queues a question into the Approvals tab (not blocking action, just "please read + answer").

```
name: 'request_ceo_input'
input: { proposal_id, question, urgency: 'low'|'normal'|'high' }
dispatch: approvalsService.queue({ kind: 'ceo_input_on_proposal', ... })
```

### 4.6 `followup_research`

Spawns a scan scoped to an existing proposal.

```
name: 'followup_research'
input: { proposal_id, focus: 'competitive'|'technical'|'market_size'|'ux', depth }
dispatch: scanService.runScopedScan({ subject: 'proposal', subject_id, focus, depth })
```

## 5. Dex behaviours

### 5.1 "Review project X"

Prompt: *"Dex, review project X"*

1. Intent parse (§04): `review_project`, params `{project_id}`
2. DraftPlan of kind `review` — enumerates what Dex will look at (files, tasks, deliverables, QA reports)
3. Runs specialists in parallel (one batch, not serialised):
   - **Stitch** reads code for structure/quality issues
   - **Rift** reads tests/coverage
   - **Nova** reviews design/UX if UI exists
   - **Echo** checks publish state, deploys, README
4. Each specialist returns a list of findings with `{severity, title, evidence, recommendation}`
5. Dex filters: obvious-task-generation findings become `create_task` calls; improvement-grade findings become `create_proposal({source:'dex_project_review', type:'project_enhancement', target_project_id, evidence_json, recommendation, signal_strength})`
6. Summary posted to chat: *"Reviewed project X. Filed 3 proposals, created 1 task for obvious fix."*

### 5.2 "Audit PS"

Prompt: *"Dex, audit PS for issues"*

1. Reads recent audit_log for error patterns (last 7 days)
2. Reads validation_reports for false-positive/negative rates
3. Reads playbook files vs. stage task histories for mismatches
4. Each finding → `create_proposal({source:'dex_ps_audit', type:'ps_improvement', target_project_id=<mission-control-id>, ...})`

### 5.3 "Research topic"

Prompt: *"Research competitors in the X space"*

1. Runs existing `scanService.runScan` with topic
2. Results processed into 1-3 proposals (source='dex_research', type='research')
3. Optionally auto-validates top proposal (CEO-configurable via `dex_settings.auto_validate_top_research`)

### 5.4 "Validate proposal Y with Sonnet"

Prompt: *"Dex, validate proposal Y with Claude Sonnet"*

1. Intent parse → `validate_proposal`
2. Dex calls `validate_proposal({id, provider:'anthropic', model:'sonnet'})`
3. Validation runs async; notification on completion

### 5.5 Autonomous cadence (configurable)

`dex_settings.auto_review_cadence_days` (default 0 = disabled). When > 0:
- Every N days, Dex auto-reviews the N most-recently-maintained projects
- Proposals filed with `source='dex_project_review'`
- CEO sees them in Proposals tab; no notification storm (bundled as weekly digest unless severity=high)

`dex_settings.auto_ps_audit_cadence_days` (default 7). Same pattern for PS audits.

### 5.6 Completion hook

When a project enters `maintain`, Dex offers in the completion report (§04 §7): *"Want me to review what we built and propose improvements?"* — CEO replies yes/no in chat; yes → runs review_project.

### 5.7 Budget-threshold-triggered

On `budget_throttle_reached` firing 3× in a rolling 7-day window for the same project, Dex auto-files a proposal: *"Budget throttle keeps hitting on project X. Recommend raising cap or reducing scope. Evidence: N audit events."*

## 6. UI updates

### 6.1 Source filter chips

New chip row above the Pending/Approved/Shelved/All tabs:

```
All  |  Market scan  |  Project review  |  PS audit  |  Research  |  CEO request  |  Specialist
```

Filters `proposals` list by source.

### 6.2 Validation chip on ProposalCard

Replace or augment `signal_strength`:

- `[✓ Validated · High]` — validation_id set, recommendation='proceed', confidence='high'
- `[⟳ Validating…]` — validation started, report pending
- `[+ Validate]` — no validation yet; click opens compact provider/model picker (same component as RunScanModal)
- `[✗ Validation flagged]` — recommendation='reject' or 'caution'

### 6.3 Ask-Dex button on ProposalDetail

Button: *"Ask Dex about this"* → opens Dex HQ chat with the proposal pre-seeded as context (system-prompt injection, proposal summary + evidence links in the prompt).

### 6.4 Merge detector badge

On ProposalCard, subtle badge if Dex detected semantic similarity to another pending proposal: `⚠ Possible duplicate of "<other title>"`. Click → opens side-by-side compare + Merge button.

Detection: semantic similarity computed on proposal creation; cached on `proposals.similar_to_json` (new column, migration 075). Similarity job runs async after creation.

### 6.5 Target-project badge on ProposalCard

Added 2026-04-19 after slice-05 live smoke caught the gap — review proposals had no visible project link.

On ProposalCard, when `target_project_id` is set, render a small badge showing the project name. Click → opens Project Detail for that project. Behaviour on the detail page:

- Badge only renders when `target_project_id` is non-null.
- Badge uses the same pill style as source chips (rounded, muted, small).
- Badge text = project name (resolved via a lookup; falls back to "Project" when the project row was deleted).
- Placement: top row of ProposalCard, after the source chip, before the signal_strength badge.
- Same badge visible on ProposalDetail header for continuity.

This pairs with the slice-05 tool-level fix (`create_proposal` requires `target_project_id` when source is project-scoped) so the field is reliably populated for every review / PS-audit proposal.

### 6.6 Evidence rendering by source

Added 2026-04-19. Evidence shape differs by source; a single generic renderer loses detail:

- `open_scan` (market scan) — `evidence_json` entries are URLs + notes. Render as a list of clickable links with optional note text.
- `dex_project_review` — entries are file:line refs from the specialist (e.g. `{kind:'note', value:'HomePage.tsx:812'}`). Render as a monospace list; when the path matches a file in the target project, deep-link it to the project file browser (a future enhancement; initial slice can leave it as plain text).
- `dex_ps_audit` — entries reference audit_log rows (`{kind:'audit_ref', value:'<audit_id>'}`). Render as clickable rows that open the Activity tab filtered to that audit id.
- `dex_research` / other — fallback generic renderer (same as today).

ProposalDetail's existing `EvidenceSection` component gets a source-aware switch to pick the right renderer. Spec agent must populate `evidence_json` entries with a `kind` field so the renderer can route.

## 7. Round-trip: proposal → project chat → proposal

When a proposal is approved with `destination='project_chat'`, current behaviour opens Project Chat for the target project. Phase E adds:

- `project_chat_messages.source_proposal_id` (migration 075) — every message in that thread tagged so CEO can jump back.
- First system message in the thread: *"This conversation is about proposal '<title>'. See Proposals tab → (link) for full context."*
- If new decisions in that chat warrant closing/rejecting the original proposal, Dex can call `update_proposal({id, status:'closed_after_chat'})`.

## 8. Dex Guide entries (§13)

New prompt examples registered:

| Category | Prompt | Tools |
|---|---|---|
| Review & Research | "Review project X and propose improvements" | read_project, run_specialists, create_proposal |
| Review & Research | "Audit PS for problems I should know about" | read_audit_log, create_proposal |
| Review & Research | "Research competitors in AI project management" | runScan, create_proposal |
| Proposals | "Validate this proposal with Claude Sonnet" | validate_proposal |
| Proposals | "Merge these duplicate proposals" | merge_proposals |
| Proposals | "Split proposal X into feature and research subparts" | split_proposal |
| Proposals | "Follow up proposal Z with deeper competitive research" | followup_research |
| Proposals | "Attach this URL as evidence to proposal Y" | attach_evidence |

## 9. Migration & schema additions

- **075 (cross-cut)** — `proposals.similar_to_json TEXT`; `project_chat_messages.source_proposal_id TEXT`.
- `proposalService.validate()` app-side enum update for `VALID_TYPES` and `VALID_SOURCES`.
- `dex_settings` seeds: `auto_review_cadence_days=0`, `auto_ps_audit_cadence_days=7`, `auto_validate_top_research=false`.

## 10. Acceptance checks

Phase E §10 is done when:

1. Dex files a project_review proposal from a chat prompt within 3 minutes for a typical project.
2. PS audit produces ≥1 proposal for mission-control based on recent audit log patterns.
3. `validate_proposal` can be triggered from chat with provider/model choice; validation runs and report links back.
4. Merge, split, attach_evidence tools work end-to-end.
5. Proposals UI source filter toggles correctly; validation chip renders states.
6. Ask-Dex from ProposalDetail opens a scoped chat with context injected.
7. Round-trip linkage in project_chat_messages.
8. Autonomous cadence settings honoured (0 = off; >0 = scheduled).

## 11. Resolved decisions

- **Source is convention, not schema enum** — enforcement in app layer, extensible without migration.
- **Type gets proper enum extension** — migration needed since routing logic depends on type.
- **Ask-Dex is chat injection, not a separate thread type** — reuses existing chat surface.
- **Autonomous cadences default off / weekly**, not aggressive — opt-in.
- **Merge detection runs async** — similarity job, not blocking create.
- **Validation is async with completion notification** — no blocking UX.

_Last updated: 2026-04-17_
