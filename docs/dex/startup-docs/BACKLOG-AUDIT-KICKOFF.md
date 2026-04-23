# BACKLOG-AUDIT-KICKOFF — refresh `open-issues.md` + slice-status docs, produce a verified recommended-order backlog

**What this file is.** A reusable session-start prompt for a fresh agent whose ONLY job is to re-audit the backlog docs and produce a verified, ranked list of remaining work — NOT to implement any slice. Paste the block below into a new Claude Code session.

**When to use.** When CEO wants an honest answer to "what's left to do" and the existing docs are stale. A lot of code has shipped recently (Phase 2 P2a–P2d, materialiser dedup, Phase 3a completion reports, Phase 3b scheduler upstream-failure handling) and none of those slices swept through `open-issues.md`, `system-concerns/modularity-map.md`, or the Phase E `SLICE-INDEX.md` to close entries, mark drift, or surface new issues. This session closes that gap before any new slice is picked up.

**Ceremony.** No code. No commits to `server/` or `src/`. ONLY doc commits that update status / add new entries / close stale ones. Plan-mode optional (the output IS itself a plan). Output goes to a single new file: `docs/audit/backlog-refresh-YYYY-MM-DD.md` + targeted status-row edits across the existing docs.

**Living tracker (added 2026-04-23).** After a refresh, the dated `backlog-refresh-YYYY-MM-DD.md` is the snapshot. The living queue is `docs/audit/outstanding-work.md` — update that as slices ship or new work surfaces. Re-run this kickoff only when `outstanding-work.md` itself feels stale (typically every 2-3 weeks or after a big slice cluster).

---

## The prompt — copy-paste below this line

```
Starting backlog audit — re-audit all slice + issue docs, produce a verified ranked list of remaining work.

We're on branch `system-audit`.

Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`

For open questions you cannot resolve from docs + repo + git log alone, provide recommendations with a one-line reason per question. Investigate drift yourself — do NOT ask me to verify facts you can check via git log, grep, sqlite3, or file reads. Reports in plain English, numbered questions, recommendations per question, concrete examples for abstract claims.

This session produces DOC CHANGES + a new ranked backlog file. Zero production code touched.

---

## STEP 1 — READ THESE DOCS IN ORDER, IN FULL

Backlog + audit state (source of truth today):
1. `docs/audit/open-issues.md` — unresolved + recently-resolved issues. Every `Status: open` or "in progress" entry needs verification.
2. `docs/audit/system-concerns/modularity-map.md` — backend + frontend refactor queue. Every "open" row needs verification.
3. `docs/audit/system-concerns/00-index.md` — the 15-concern list; cross-reference against open-issues.
4. `docs/audit/test-suite-health.md` — #T01 drift inventory; rerun the full suite to see if the count shifted.
5. `docs/audit/handoff-2026-04-21.md` — full history of addenda from Phase 3a, smoke-race fix, materialiser dedup, Phase 3b. Cross-reference every "shipped" claim against `git log`.

Phase E slice status:
6. `docs/dex/phase-e/SLICE-INDEX.md` — Status column says slice 1 + 2 DONE, but the Recommended-order text below references slices 4 / 5 / 5.6 as shipped 2026-04-19. Find out which is correct for every slice.
7. `docs/dex/phase-e/START-HERE-TOMORROW.md` — older handoff, may contain stale claims.

Phase 2 slice status:
8. `docs/dex/phase-2-projects-settings/00-index.md` + `08-implementation-slices.md` — P2a–P2e state. P2a/P2b/P2c/P2d claim shipped; P2e gated on 2-week soak.

Recent plan files:
9. `/home/paul/.claude/plans/purrfect-finding-hinton.md` — the most recent approved plan (scheduler upstream-failure handling, Phase 3b). Reflects the latest design language.

Memory (`~/.claude/projects/-home-paul/memory/`):
10. `MEMORY.md` — index.
11. `project_phase_e_state.md` — Phase E shipped/next order.
12. `project_system_audit_branch.md` — branch operational history.
13. Any feedback files that bear on how to rank items (e.g. `feedback_fix_it_once.md`, `feedback_report_format.md`).

## STEP 2 — VERIFY ENVIRONMENT + GIT STATE

- `git branch --show-current` must return `system-audit`.
- `git log --oneline -40` — capture the last 40 commit titles; cross-reference against docs that claim slices shipped. Any doc claiming a commit SHA that doesn't appear in `git log` is stale.
- `systemctl --user is-active mission-control-dev.service` — note state; can stay running (read-only session).

## STEP 3 — VERIFY EVERY open-issues.md ENTRY

For each `### #NNN` entry that is NOT marked `✅ resolved`, verify:

1. **Does the bug still exist?** Spot-check by:
   - Reading the source file/line the entry cites.
   - Running the reproduction steps if documented.
   - Checking `git log --all -- <path>` for commits that may have closed it.
2. **Has it been stop-gapped without a ✅ update?** Look for follow-up commits referencing the issue number. #014 + #015 are known to be in this state per the modularity-map (closed by L5a `bac81da` but open-issues still says open).
3. **Has the priority changed?** A 🔴 that's now behind a dozen other bugs may have effectively dropped to 🟡; a 🔵 that's blocking UX may have bumped to 🟡.
4. **Is the recommended fix still right?** Recent refactors may have introduced a simpler fix path.

Output: a per-entry verification table in the new `docs/audit/backlog-refresh-YYYY-MM-DD.md`. Columns: issue #, current-status-claim, verified-status, priority, notes, recommended next action.

Flag entries where the "Recommended fix" in open-issues still points at code that no longer exists.

## STEP 4 — VERIFY MODULARITY MAP

For each row in `docs/audit/system-concerns/modularity-map.md`:

1. **Shipped rows** — verify the cited commit SHA exists in `git log`; verify the file size claim (`wc -l <file>`) is within ±20% of what the doc says.
2. **Open rows** — verify the file still exists + line count; a file that was 875 lines may now be 950 (more pressure) or 400 (auto-split already happened via recent refactors).
3. **New refactor candidates** — grep for any `server/services/` or `src/` file that now exceeds 700 lines and isn't already tracked. Examples worth checking after Phase 3 work:
   - `server/services/dex/chainFailureService.js` (just created)
   - `server/services/dex/e2eSmokeService.js` (grew during smoke fixes)
   - `server/services/dex/completionReportService.js` (grew during Phase 3a)
   - `server/services/workQueueService.js` (grew during Phase 3b)
4. **Frontend F5 (StageSettingsDialog)** — will be deleted by P2e; should drop off the queue.

Output: refreshed table in the new doc + edits to `modularity-map.md` itself (mark shipped, add new candidates, remove obsolete).

## STEP 5 — VERIFY PHASE E SLICE INDEX

`docs/dex/phase-e/SLICE-INDEX.md` status column vs memory (`project_phase_e_state.md` says 1/2/4/5/5.6/6 shipped):

For each slice (1 through 11):
1. Does the status column match memory? If not, which is right?
2. If shipped — find the commits. Update the status column + "Recommended order" list accordingly.
3. If pending — is the design doc still current? Any dependencies changed?

Pay special attention to:
- Slice 6.5 (smoke harness) — clearly exists and has been extended heavily. Is it "pending" because of Flavour B specifics?
- Slice 11 (Notifications & Receipts) — placeholder. Given Phase 3a + 3b shipped a lot of notification work, is the scope still the same?

Output: refreshed SLICE-INDEX.md status column + updated Recommended-order list.

## STEP 6 — SURFACE NEW ISSUES FROM RECENT WORK

Scan for issues that may have been introduced or surfaced by recent slices but were never logged. Cover:

- Phase 2 (P2a–P2d) commit bodies — any "follow-up" or "known leftover" callouts that never became an open-issue?
- Phase 3a (reports_mode) — `completionReportService.gatherStats` tier distribution still empty per the handoff addendum. Is that an open-issue already, or needs one?
- Phase 3b (upstream-failure handling) — the dex-role chat message + assistant-role notification-channel message now both post to the project chat (potential duplication). Raise as a new issue if CEO wants it consolidated.
- Smoke race fix — any cleanup notes or orphan state from the stuck project `dd174fef-…c034`?
- `draftPlanBuilder.listRemainingTasks` permissiveness (cosmetic after materialiser dedup) — promote to an issue or accept as cosmetic?
- Preset-vs-harness autonomy drift — `seedSmokeProject` hardcodes `supervised` vs Smoke preset `autonomous`.

For each newly-surfaced issue: add an entry to open-issues.md with severity + root-cause + blast-radius + recommended-fix sections per the existing schema.

## STEP 7 — WRITE THE REFRESHED BACKLOG

Produce `docs/audit/backlog-refresh-<YYYY-MM-DD>.md` with:

- **Verified unresolved open-issues** — ranked. Columns: issue #, severity, one-line summary, recommended slice, size estimate.
- **Verified pending slices** (Phase E + Phase 2 + modularity map) — ranked.
- **Recommended CEO-driven order for the next 5 slices** — dependency-aware, highest-value-first. Each entry explains WHY it's ranked where it is (what it unblocks, what it closes).
- **Discarded or closed items** — one-line per stale entry; explicit so CEO can see what the audit collapsed.
- **Parking-lot observations** — anything surfaced that deserves future attention but isn't slice-able today.

## STEP 8 — COMMIT IN PIECES

Per-concern commits only. Examples:
- `docs(audit): mark #014 + #015 resolved by L5a`
- `docs(phase-e): update SLICE-INDEX status column to reflect shipped 4/5/5.6/6`
- `docs(audit): refreshed backlog ranking — 2026-MM-DD`
- `docs(modularity): add chainFailureService + workQueueService post-Phase-3b size refresh`

## STEP 9 — REPORT

Before any doc commit, reply with:

a. **Branch + service state** (one line).

b. **Shipped-commit cross-check** — list of docs that claim a SHA that isn't in `git log`. Zero items = docs match reality.

c. **Delta summary** — X entries in open-issues were stale; Y slices needed status flips; Z new issues surfaced.

d. **Recommended top 3 next-slice picks** with a 2-line rationale per pick.

e. **Open questions** you cannot resolve. Specifically: anything where the "right priority" depends on CEO intent (e.g. "ship the pretty Integrations pill before or after the unblocking notification cleanup").

Wait for me to confirm the top-3 + open questions before committing docs.

---

## CONTEXT YOU INHERIT

- Branch `system-audit` is local-only; never push without explicit "ship".
- Shipped on this branch (most recent first): Phase 3b (upstream-failure handling), Phase 3a + planMaterialiser dedup, smoke-race fix + reports_mode resolver wiring, Phase 2 P2a–P2d + follow-ups, L1/L2/L3/L5/L5a/L6/L7/L8, M1/M2.
- Memory entry `project_phase_e_state.md` is the current Phase E ship-list source of truth if SLICE-INDEX.md disagrees.
- The P2e soak window ends ~2026-05-06.
- Test-run rule: stop PS before any `vitest run`; run one suite at a time.

## Expected acceptance gates for this session

- `docs/audit/backlog-refresh-<date>.md` exists with all 5 sections from STEP 7.
- `docs/audit/open-issues.md` status column matches reality — #014, #015 flipped to ✅ (or confirmed still open with a reason); any stale entries resolved.
- `docs/dex/phase-e/SLICE-INDEX.md` status column matches reality.
- `docs/audit/system-concerns/modularity-map.md` shipped rows verified + any obsolete open rows removed + new refactor candidates added.
- Zero commits outside `docs/`.

## The team (for context)

- Me (Paul) — CEO; drive Dex via chat in Dex HQ.
- Dex — Chief of Staff at `~/.openclaw/agents/main/`. Reasons + executes via the PS supervisor.
- Specialists — on-demand engines: Knox (architect), Nova (design), Stitch (code quality / wireframe), Stride (engineering), Rift (QA), Echo (publish + ops).
```

---

## Maintenance notes for future sessions

- **After this session ships**, the next agent reads the new `docs/audit/backlog-refresh-<date>.md` instead of guessing. Keep re-running this kickoff every 2–3 weeks or after any slice cluster that touches notification/scheduler/plan code.
- **If `open-issues.md` grows past 25 entries**, split by severity or by area (scheduler / notifications / UI / plan machinery) — the flat list stops scaling.
- **If a slice cluster (like Phase 3b) adds 3+ known leftovers**, consider making backlog-refresh part of the cluster's close-out commit rather than a separate session.
