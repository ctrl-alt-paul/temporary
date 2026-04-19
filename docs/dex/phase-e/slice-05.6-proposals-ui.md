# Slice 05.6 — Proposals UI pass (§10 §6 + §7)

**Status:** pending
**Depends on:** slice 5 (review_project must file proposals with target_project_id + source='dex_project_review'). Does NOT depend on slice 6.
**Estimated size:** medium (1 day)

## 0. Why this slice exists

Slice-05's live smoke test exposed that the Proposals page was built for discovery-style proposals only. Review-sourced proposals (which slice 5 now creates) look generic: no target-project indicator, no source filter, no review-aware evidence rendering, no merge-detector hints. CEO flagged this immediately. The spec already addresses it — `docs/dex/phase-e/10-dex-proposals.md` §6 covers the full UI — but there was no slice planned to implement it, so it was drifting toward "probably slice 9". Caught during the slice-05 audit and pulled forward.

§6 was also missing two items the smoke test surfaced: a target-project badge (§6.5) and source-aware evidence rendering (§6.6). Both added to the spec 2026-04-19 in the same commit that added this slice doc. Implement the whole of §6 + §7, not a subset — CEO's "fix it once" principle.

## 1. MUST READ FIRST (before any code)

- `docs/dex/phase-e/10-dex-proposals.md` §6 (all subsections including §6.5 + §6.6 added 2026-04-19) and §7 round-trip linkage.
- `docs/dex/phase-e/slice-05-review-project.md` §4 — review proposals shipped with `source='dex_project_review'`, `target_project_id` populated, `evidence_json` containing file:line notes.
- `docs/agent-references/coding-standards.md` — especially the design-tokens rule for the new filter chip row.
- `docs/agent-references/ps-db-schema.md` — for `proposals.similar_to_json` shape (populated by `proposalSimilarityService`).

## 2. Opening prompt (copy into fresh session)

> We're picking up slice 05.6 on branch `phase-e-dex-intelligence`.
> Read `docs/dex/phase-e/slice-05.6-proposals-ui.md` in full, then
> `docs/dex/phase-e/10-dex-proposals.md` §6 + §7. Cross-check each §6 item
> against the current Proposals UI (`src/features/proposals/`) before coding
> — some pieces partially exist. Commit per acceptance criterion.

## 3. Mistakes we made last time — don't repeat

N/A — first slice of this area.

Cautions (from slice-05 smoke):
- `target_project_id` IS populated on new review proposals (slice-05 hotfix `c11c8e8`). Old scan proposals have it `null`. Badge must handle null cleanly.
- Source-filter chips must not break the existing status tabs (pending / approved / shelved / all). Filter state is two-dimensional: status × source.
- `similar_to_json` is cached async with a 0.2 Jaccard floor; only show the merge badge when score ≥ 0.5 to avoid noisy false-positive matches (threshold tunable via a const).

## 4. What's shipped (context)

- Slice 5 delivers review proposals with `source='dex_project_review'`, `type='project_enhancement'`, `target_project_id` set, `evidence_json` containing `{kind:'note', value:'file:line'}` entries.
- `proposals.similar_to_json` is populated on creation (migration 075 + `proposalSimilarityService`).
- `ProposalCard` already renders source string with a source-aware icon switch but no filter.
- `ProposalDetail` has `EvidenceSection` but it's one renderer for all sources.
- No source filter, no target-project badge, no Ask-Dex button, no merge badge today.

## 5. What this slice ships — acceptance criteria

### 5a. Source filter chip row (§6.1)

- [ ] New chip row above the existing status tabs on `ProposalsPage`. Chips: `All | Market scan | Project review | PS audit | Research | CEO request | Specialist`.
- [ ] Clicking a chip filters proposals by `source` (or "All" = no source filter). Combines with existing status filter (both apply).
- [ ] Selected chip persists across tab switches within the page session; resets on page mount.

### 5b. Target-project badge on ProposalCard + ProposalDetail (§6.5)

- [ ] `ProposalCard` renders a small pill badge showing the project name when `target_project_id` is non-null. Click → routes to the project detail page.
- [ ] `ProposalDetail` header shows the same badge.
- [ ] Badge uses design tokens — no hardcoded colours. Style matches existing source/signal pills.
- [ ] Gracefully handles deleted projects (badge falls back to "Project (deleted)" text, not a crash).

### 5c. Validation chip on ProposalCard (§6.2)

- [ ] `ProposalCard` renders a validation-state chip based on `validation_id`, validation `recommendation`, and `confidence`:
  - `[✓ Validated · High]` — validation_id set, recommendation='proceed', confidence='high'
  - `[⟳ Validating…]` — validation started, report pending
  - `[+ Validate]` — no validation yet; click opens the provider/model picker (same component the detail page already uses)
  - `[✗ Validation flagged]` — recommendation='reject' or 'caution'
- [ ] Clicking `[+ Validate]` on a card triggers the same validation flow as the detail-page button, without navigating away.

### 5d. Ask-Dex button on ProposalDetail (§6.3)

- [ ] New button on `ProposalDetail`: "Ask Dex about this".
- [ ] Click → navigates to Dex HQ chat, with a prepended system-role message that includes the proposal title, summary, recommendation, and first two evidence entries. CEO can immediately type follow-up questions with full context loaded.
- [ ] Message injection uses existing session mechanism — new session if none open for the proposal's target_project_id, otherwise append to the existing one.

### 5e. Merge detector badge (§6.4)

- [ ] `ProposalCard` renders a subtle warning badge when `similar_to_json` contains ≥1 match with score ≥ 0.5 AND that match is still pending/approved. Text: `⚠ Possible duplicate of "<title>"` (truncated).
- [ ] Click → opens a side-by-side compare view (new `ProposalCompareView` component or inline accordion). Compare view has a **Merge** action that calls the existing `merge_proposals` tool (primary = the one with more evidence / higher signal_strength; the other merges into it).
- [ ] Threshold is a const in the component; easy to tune.

### 5f. Source-aware evidence rendering (§6.6)

- [ ] `EvidenceSection` in `ProposalDetail` picks a renderer based on `proposals.source`:
  - `open_scan` → URL list (existing renderer)
  - `dex_project_review` → monospace file:line list (each entry: `{kind, value, note?}`; render `value` with `font-mono`; show `note` inline if present). No deep-linking yet — plain text is fine for this slice.
  - `dex_ps_audit` → placeholder "Audit references" list (`audit_ref` entries display the ref id; clickable navigation to Activity tab is a future enhancement, out of scope here).
  - Fallback → existing generic renderer.
- [ ] Evidence shape is tolerant: missing `kind` falls back to generic; missing `value` is skipped.

### 5g. Round-trip linkage (§7) — minimum viable slice

- [ ] `project_chat_messages.source_proposal_id` column already exists (migration 075). Add it to the `project_chat_messages` insert path used by `approveToProjectChat`. Every message in a thread that was opened from a proposal carries that id.
- [ ] First system message in the thread says: *"This conversation is about proposal '<title>'. See Proposals tab → link for full context."* — pure message insertion, no UI component change beyond rendering the link.
- [ ] `update_proposal({id, status:'closed_after_chat'})` flow works end-to-end (toolbelt route + `VALID_STATUSES` include the value — both already in `proposalService.js`; just verify coverage).

### 5h. Verification + sign-off

- [ ] Tests added (see §7).
- [ ] Typecheck clean; service boots clean; no new console warnings in browser devtools on Proposals page.
- [ ] CEO confirms: opens Proposals page, toggles source filter (sees review-only results), opens a review proposal (sees project badge + monospace evidence + merge badge if duplicates exist), clicks Ask Dex (lands in chat with context), triggers Validate from card (flow starts without leaving the page).

## 6. Files you'll touch

### Frontend
- `src/features/proposals/ProposalsPage.tsx` — add source filter chip row; compose status × source filter.
- `src/features/proposals/ProposalCard.tsx` — target-project badge, validation chip, merge badge.
- `src/features/proposals/ProposalDetail.tsx` — target-project badge in header, source-aware `EvidenceSection`, Ask-Dex button, first-system-message when opened from a project-chat round-trip.
- `src/features/proposals/ProposalCompareView.tsx` (new) — side-by-side compare + merge action.
- `src/features/proposals/ValidationChip.tsx` (new) — small self-contained chip component; shared between card + detail.

### Backend
- `server/services/proposalService.js` `approveToProjectChat` — pass `source_proposal_id` into `project_chat_messages` inserts; write the "this conversation is about proposal X" system message.
- No new migrations required — all columns already exist.

### Tests
- `tests/proposals-ui-filter.test.tsx` (new) — source filter filters the list correctly; combines with status filter.
- `tests/proposals-merge-badge.test.tsx` (new) — badge visible when `similar_to_json` has ≥0.5 match; merge action calls `merge_proposals`.
- `tests/proposals-roundtrip-linkage.test.ts` (new, backend) — `approveToProjectChat` writes `source_proposal_id` on the seeded message.
- `tests/proposals-evidence-render.test.tsx` (new) — renderer switches by source; tolerant of missing fields.
- Existing test files may need updates if they assert card shape.

## 7. Tests to add

- `tests/proposals-ui-filter.test.tsx`
- `tests/proposals-merge-badge.test.tsx`
- `tests/proposals-roundtrip-linkage.test.ts`
- `tests/proposals-evidence-render.test.tsx`

Run individually: `npx vitest run tests/<file>`.

## 8. Known gotchas + research-first items

- **Research first:** confirm the current `ProposalCard` layout bounds — the existing source chip + signal badge already take horizontal space. Target-project badge + validation chip + merge badge could overflow on narrow viewports. Check the card's grid / flex shape before adding four new chips.
- **Research first:** validation chip states — look at `ProposalDetail.handleValidate` for the existing validate flow. `[+ Validate]` on the card should reuse that handler, not reinvent it.
- **Research first:** `proposalSimilarityService.detectAndCache` threshold (`SCORE_FLOOR=0.2`). The merge badge threshold here (0.5) is intentionally higher — 0.2 catches too much. Don't change `SCORE_FLOOR`; filter at render time.
- **Research first:** Ask-Dex session mechanism. Look at how Dex HQ chat opens sessions (`ensureProjectSession` in `sessionService`) — prepending a system message to a brand-new session vs. appending to an existing one may behave differently in the chat rendering path.
- **Don't couple this to slice 6.** The completion hook (slice 6) will trigger more reviews → more proposals. We want this UI in place before that, not after.
- **Don't implement Ask-Dex as a separate thread type.** Per §11 resolved decisions: "Ask-Dex is chat injection, not a separate thread type — reuses existing chat surface."
- **Don't touch `similar_to_json` generation or threshold defaults.** That's `proposalSimilarityService`'s job, not this slice's.
- **Source list is convention, not schema.** If CEO adds a new source in future (e.g. `ceo_reactive`), the filter chip row should be extensible — consider reading the distinct-source list at runtime rather than hardcoding, OR hardcode today with a clear extension pattern.
