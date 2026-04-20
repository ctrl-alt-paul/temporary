# Slice 09 — UI parity remainder (§07)

**Status:** pending
**Depends on:** slices 2, 3 ideally shipped (because this slice touches the Dex HQ chat message rendering + task cards + shared time formatter that those slices also modify).
**Estimated size:** medium (1 day)

## 1. MUST READ FIRST

- `docs/dex/phase-e/07-ui-parity.md` — full scope. This slice closes EVERYTHING in that spec that slice 2 didn't already cover. Verify by comparing against what slice 2 shipped (`slice-02-ui-visibility.md` §5 acceptance list).
- `docs/dex/phase-e/04-completion-workflow.md` §3.2 — the canonical plan-message format (so new inline buttons match the template).
- `docs/agent-references/coding-standards.md` — especially the design-tokens-only rule.

## 2. Opening prompt

> Slice 9 on branch `phase-e-dex-intelligence`.
> Read `docs/dex/phase-e/slice-09-ui-parity.md` + §07 spec end-to-end.
> Cross-reference each gap in §07 §1's table against what earlier slices
> shipped. **Do not re-ship work already done in slice 2.**

## 3. Mistakes we made last time — don't repeat

- **Background LLM in a sync render path.** Slice 1's audit caught three bugs in plan-preview rendering; one came from confusing sync-vs-async flow. Keep the UI render synchronous; any LLM-enhanced text arrives via background patch (same pattern used by planService rationale refresh).
- **Tz-hardcoded formatters.** `dateTimeFormat.ts` already has a bug where `en-AU` + no `timeZone` param can cause drift when the user's machine isn't AEST. Fix globally; don't paper over per-call.

## 4. What's shipped (context)

Earlier slice 1 fixed the SQLite-datetime UTC interpretation bug in `dateTimeFormat.toDate`. The timezone parameterisation is still missing.

Slice 2 (expected):
- Task card's "who ran what" meta row (Specialist · engine/model · duration · cost · session link)
- AgentsTab labels corrected per phase-e/01
- Projects tab replicates stage settings

Everything else in §07 §1's table is still open.

## 5. What this slice ships — acceptance criteria

- [ ] **Mobile engine/model selector** — remove the `isDesktop` gate at `ChatPanel.tsx:177` (line number as of 2026-04-18; the §07 spec references `:169` — line drifted). Render a compact mobile variant (icon-triggered bottom sheet with engine+model pickers).
- [ ] **Per-message stats parity** — extract `src/components/chat/MessageStats.tsx` (new shared). Renders agent + time + input/output tokens + context % + model + cost. Replace inline rendering in:
  - `src/features/chat/AssistantMessageStats.tsx` (project chat)
  - `ChatPanel.tsx` `DexMessageBubble` (Dex HQ chat)
  - Anywhere else surfacing message meta
- [ ] **Last-session persistence** — `useDexSessions` writes the last-active session id to `localStorage` + re-hydrates on mount. Falls back to global session if the persisted id doesn't exist anymore.
- [ ] **Task card engine/model display** (if slice 2 didn't cover this, do it here). Specialist + engine/model badge on `src/features/tasks/TasksPage.tsx:50-115`.
- [ ] **Shared formatter timezone-aware**. `dateTimeFormat.ts` accepts optional `timeZone` param; default reads `dex_settings.default_timezone` at render time. `en-AU` stays as the locale.
- [ ] **Activity + Approvals custom `timeAgo`** replaced with the shared formatter.
- [ ] **Toast uses shared formatter** (`NotificationToast.tsx:76`).
- [ ] **Inline DraftPlan action buttons** — spec 04 §3.2 wants `[Approve and begin] [Hold] [Cheapest] [Fastest] [Cancel]` as clickable buttons on plan messages. Wire to `/api/dex/plans/:id/decide`. Hide when plan status ≠ pending.
- [ ] Tests updated where test expectations mentioned hard-coded `en-AU` output.
- [ ] Typecheck clean; service boots; CEO confirms: Dex HQ on mobile shows compact engine picker; message stats match project chat; localStorage persists last session; toasts render time in configured tz.

## 6. Files you'll touch

### Frontend
- `src/features/dex/components/ChatPanel.tsx` — remove `isDesktop` gate; embed compact selector; replace inline stats with shared component.
- `src/features/dex/hooks/useDexSessions.ts` — add localStorage persistence (read in the initialiser, write on change).
- `src/components/chat/MessageStats.tsx` (new) — shared component.
- `src/features/chat/AssistantMessageStats.tsx` — migrate to shared.
- `src/features/dex/components/ActivityTab.tsx` — remove `timeAgo`, use `formatDateTime` / `formatTimeShort`.
- `src/features/dex/components/ApprovalsTab.tsx` — same.
- `src/components/ui/NotificationToast.tsx:76` — same.
- `src/services/dateTimeFormat.ts` — add `timeZone` optional param to all exports; read `default_timezone` dex_setting as fallback.
- `src/features/tasks/TasksPage.tsx:50-115` — engine/model badge + specialist (if slice 2 didn't land this).
- DraftPlan action buttons — add to `DexMessageBubble` in `ChatPanel.tsx` when `message.plan_json` is present and plan status=pending.

### Backend
- No new routes strictly needed (plan decision route exists from §04). Confirm the POST endpoint matches what the buttons will call: `POST /api/dex/plans/:id/decide` with `{action}`.

### Tests
- `tests/dateTimeFormat.test.ts` — extend with timezone param cases.
- `tests/plan-action-buttons.test.tsx` (new) — rendering smoke test.

## 7. Tests to add

Run individually.

- Extended `tests/dateTimeFormat.test.ts`
- `tests/plan-action-buttons.test.tsx` (if component test infra is available; otherwise manual CEO sign-off)

## 8. Known gotchas + research-first items

- **Research first:** confirm slice 2 didn't already ship task-card engine/model display. If it did, skip that bullet in §5 and cross-link to the slice-2 commit.
- **Research first:** the existing `AssistantMessageStats` component shape. Match your shared extraction to the current API so the callers migrate cleanly.
- **Research first:** where `dex_settings.default_timezone` is surfaced. If there's no setting yet, add it (default `'Australia/Brisbane'`) — but **check first** to avoid duplicating with any existing timezone setting (`daily_digest_timezone` exists; they're separate concepts).
- **DraftPlan buttons — plan status.** `decide_plan({action:'cancel'})` needs the button set to hide after cancel. `dex_messages.plan_id` + `plans` state is the source of truth (**research first** — check how planService marks a plan as decided; it may just log an audit event rather than flipping a `status` column).
- **localStorage quota edge case.** Persisting session ids is cheap but do not serialize large objects. Just the session id string.
- **Don't touch the canonical plan markdown table.** Slice 1 locked that format; §07 adds interactive buttons BESIDE the table, not inside it.
- **Don't break existing tests.** Several tests hardcode `en-AU` formatted strings. Update them rather than loosening the format.
