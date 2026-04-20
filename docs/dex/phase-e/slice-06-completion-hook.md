# Slice 06 — Completion "Want me to review?" (§10 §5.6)

**Status:** pending
**Depends on:** slice 5 (`review_project` tool must exist and be callable)
**Estimated size:** small (half day)

## 1. MUST READ FIRST

- `docs/dex/phase-e/10-dex-proposals.md` §5.6 — the completion-hook behaviour.
- `docs/dex/phase-e/04-completion-workflow.md` §7 — the launch→maintain completion report flow this hook piggybacks on.
- `docs/dex/phase-e/slice-05-review-project.md` — understand how `review_project` is invoked before wiring the hook.
- `docs/agent-references/coding-standards.md`.

## 2. Opening prompt

> Slice 6 on branch `phase-e-dex-intelligence`.
> Slice 5 (`review_project` composite) MUST be shipped first — if it isn't,
> stop and inform me. Read `docs/dex/phase-e/slice-06-completion-hook.md` in
> full + §5.6 of the dex-proposals spec.
> Research first: the completion report service lives at
> `server/services/dex/completionReportService.js` (verified
> 2026-04-18). It's invoked from `server/services/gateService.js:347-352`
> on launch→maintain advance. Confirm the current signature of
> `generateCompletionReport(projectId)` before extending.

## 3. Mistakes we made last time — don't repeat

1. **Don't fire the hook on stage advance when the advance was a send-back/rollback.** The spec intends "project entered `maintain` via a happy-path completion". Gloworm 2.1 had stage re-advances triggered by orphaned deliverables — a completion-hook trigger there would spam. Gate on `fromStage='launch' && toStage='maintain' && not-a-rollback`.
2. **Idempotency.** CEO may re-approve a deliverable, trigger `reviewDeliverable` again, and fire AUTO_ADVANCED a second time (slice-1 audit caught a related bug). The completion hook must be idempotent — post the offer exactly once per project entering maintain.

## 4. What's shipped (context)

- `server/services/dex/completionReportService.js` (verified 2026-04-18) exports `generateCompletionReport(projectId)`. Invoked from `server/services/gateService.js:347-352` on `fromStage='launch' → toStage='maintain'` advance.
- `reviewDeliverable` is idempotent (slice-1 audit, `1a546be`).
- `review_project` tool shipped in slice 5 — depends on that slice landing.

## 5. What this slice ships — acceptance criteria

- [ ] `completionReportService.generateCompletionReport` extended to append: *"Want me to review what we built and propose improvements? Reply 'yes' to run a project review."*
- [ ] Intent parser recognises CEO replying `yes` / `review it` / `go ahead and review` in the session context **immediately after** a completion report, as `intent='review_project'` with params `{project_id=<from the most recent completion report>}`.
- [ ] Idempotency: the hook posts the offer exactly once per `(project_id, completion_report_id)` pair. Track in a new `dex_settings` key (`completion_review_offered.<project_id>`) or a dedicated `audit_log` entry with event type `COMPLETION_REVIEW_OFFERED`.
- [ ] If CEO replies "no" or doesn't reply within 24h, the offer expires — `dex_settings.completion_review_expiry_hours` (default 24).
- [ ] Tests added.
- [ ] Typecheck clean; service boots; manual test with a fresh project reaching maintain.
- [ ] CEO confirms: complete a project end-to-end (or fake-advance one to `maintain`); see offer in chat; reply "yes"; review_project DraftPlan appears for approval.

## 6. Files you'll touch

### Backend
- `server/services/dex/completionReportService.js` — append offer line; log `COMPLETION_REVIEW_OFFERED`.
- `server/services/gateService.js:347-352` — no change needed (already the invocation site).
- `server/services/dex/intentParser.js` — add rule for post-completion "yes" / "review it" → `review_project` intent with the last-completed project id pulled from session context. **Research first:** how does the parser access session history? It may need a new signature accepting `{sessionId, recentAuditContext}` — `grep -n "export function parseIntent\|parseIntent\(" server/services/dex/intentParser.js`.
- `server/db/migrations/0NN_completion_review_seed.sql` (optional) — if you need the expiry setting seeded.

### Tests
- `tests/completion-review-hook.test.ts` (new) — hook fires exactly once per project; honours "no" reply; expires after 24h.
- Extend `tests/dex-intent-parser.test.ts` — "yes" after COMPLETION_REVIEW_OFFERED audit resolves to `review_project` with the right project_id.

## 7. Tests to add

Run individually.

- `tests/completion-review-hook.test.ts`
- Extended `tests/dex-intent-parser.test.ts`

## 8. Known gotchas + research-first items

- **Research first:** what event/audit fires when a project enters `maintain`? It's `GATE_APPROVED` with metadata `{fromStage:'launch', toStage:'maintain'}`. `grep -n "launch.*maintain" server/services/gateService.js server/services/completionReportService.js`.
- **Research first:** how does the intent parser currently scope to a project? If it only takes the message text and not session history, you'll need to thread audit-log context in.
- **Don't re-fire on stage rollback.** Spec assumes forward movement. A `maintain → launch` send-back followed by another `launch → maintain` should NOT re-offer unless CEO explicitly asks.
- **Expiry handling.** A CEO who clicks away for a day shouldn't come back to a stale offer that triggers review of a project they've moved on from. The 24h timeout is a safety net; the audit `COMPLETION_REVIEW_OFFERED` carries a timestamp the intent parser can check.
- **Don't build a big review-offer UI surface.** The offer is a chat message (markdown). CEO reply is natural language. No buttons, no modals.
- **Thread slice 8** (autonomous cadence) can run review_project on a schedule. This hook is the *event-driven* path. The two must not double-fire — if a cadence review just ran for this project within 72h, skip the completion offer.
