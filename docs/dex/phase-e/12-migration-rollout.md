# Phase E §12 — Migration & Rollout

**Status:** Draft (2026-04-17)
**Scope:** Ordering of migrations 073–077, inventory of breaking vs. additive changes, feature flags, rollback procedure, smoke tests. Phase E is large; this doc is the landing-strip.

---

## 1. Migration inventory

Listed in dependency order. All additive unless flagged otherwise.

### 073 — Authority + decisions + floors

| Change | Kind |
|---|---|
| `CREATE TABLE authority_rules` + seed rows (§01) | additive |
| `ALTER task_run_attempts ADD decision_json TEXT` | additive |
| `ALTER task_run_attempts ADD engine_used TEXT` | additive |
| `ALTER projects ADD min_tier_override INTEGER` | additive |
| `ALTER project_stage_settings ADD min_tier_override INTEGER` | additive |
| Document `paused_quality_floor`, `paused_credits` as valid task statuses | non-DB |

### 074 — Calendar intelligence

| Change | Kind |
|---|---|
| `ALTER work_queue ADD plan_id TEXT` | additive |
| `ALTER work_queue ADD plan_sequence INTEGER` | additive |
| `ALTER work_queue ADD depends_on_job_id TEXT` | additive |
| `CREATE INDEX idx_work_queue_plan ON work_queue(plan_id, plan_sequence)` | additive |
| `ALTER tasks ADD estimated_duration_min INTEGER` | additive |
| `ALTER tasks ADD complexity_bucket TEXT` | additive |
| App-level: extend `workQueueService.VALID_TYPES` to add `'block'`; scheduler short-circuits on `type='block'` | code-only |

### 075 — Notifications + proposals

| Change | Kind |
|---|---|
| `ALTER notification_preferences ADD task_id TEXT` | additive |
| `CREATE INDEX idx_notification_prefs_task ON notification_preferences(scope, task_id, event_type)` | additive |
| `ALTER proposals ADD similar_to_json TEXT` | additive |
| `ALTER project_chat_messages ADD source_proposal_id TEXT` | additive |
| `VALID_TYPES` in `proposalService.validate()` updated (app-level, no DB) | non-DB |
| `NOTIFICATION_RULES` in dispatcher extended (app-level) | non-DB |

### 076 — Dex settings + autonomy + budget gates

| Change | Kind |
|---|---|
| Seed new keys in `dex_settings`: `scheduling_slot_min=15`, `scheduling_pack_mode='strict'`, `scheduling_working_hours={}`, `min_viable_tier_defaults={...}`, `quality_floor_paused_retry_min=30`, `credits_healthy_pct=10`, `credits_warn_pct=5`, `credits_pause_pct=1`, `auto_review_cadence_days=0`, `auto_ps_audit_cadence_days=7`, `auto_validate_top_research=false`, `validator_max_retries=3`, `credits_snapshot_retention_days=90` | additive |
| `ALTER projects ADD autonomy_json TEXT` | additive |
| `ALTER projects ADD coding_standards_mode TEXT DEFAULT 'strict'` | additive |
| `ALTER projects ADD total_cost_usd REAL DEFAULT 0` | additive |
| `ALTER projects ADD cost_updated_at TEXT` | additive |
| `ALTER projects ADD brief_signals_json TEXT` | additive |
| `ALTER task_deliverables ADD validator_results_json TEXT` | additive |
| `ALTER task_deliverables ADD reviewer_model TEXT` (§08 stub) | additive |
| `ALTER task_deliverables ADD reviewer_report TEXT` | additive |
| **Drop** `dex_settings['daily_digest_timezone']` key (migrate digest to `default_timezone`) | **removal** (coordinated) |

### 077 — OS definitions seeds

| Change | Kind |
|---|---|
| Insert `os_definitions[kind='engineering_constraints', key='v1']` with constraints block | additive |
| Insert `os_definitions[kind='dex_guide', key='v1']` with Phase E prompt examples | additive |
| `os_bindings` rows: constraints bound to `department=engineering` | additive |
| Seed `agent_config` ladder rows for all specialists (§01 §1 roster) — if not already seeded in Phase B | additive (idempotent) |
| `CREATE TABLE credits_daily` (§11) | additive |

## 2. Breaking changes inventory

Only one breaking change in all of Phase E: **removal of `daily_digest_timezone` setting** (migration 076).

Mitigation:
- Pre-migration: app logs a warning if anything reads `daily_digest_timezone` — find all call sites before the migration runs.
- Migration script: if `daily_digest_timezone` key exists and differs from `default_timezone`, copy value to `default_timezone` with a one-line audit note, then drop key.

All other changes are additive column adds + new tables. Existing queries and reads continue to work.

## 3. Feature flags

A few behaviours ship behind `dex_settings` flags so they can be toggled at runtime:

| Flag | Default | Controls |
|---|---|---|
| `phase_e.tier_resolver.enabled` | `true` | If false, falls back to current `cliEngineService.getEffectiveEngine` logic |
| `phase_e.quality_floor_veto.enabled` | `true` | If false, specialists can't veto (but decision record still written) |
| `phase_e.validators.enabled` | `true` | If false, deliverables never go to `validator_failed` |
| `phase_e.planner.enabled` | `true` | If false, `plan_project_schedule` returns "not available" |
| `phase_e.autonomy_json.enabled` | `false` (initially) | If false, ignores `autonomy_json`, uses legacy `dex_autonomy_mode` |
| `phase_e.readme_rule.new` | `true` | If false, uses old build→test/launch→maintain rule |

CEO can toggle individually during rollout. Clean revert path.

## 4. Rollout order (day-by-day sketch)

Assumes on a feature branch `phase-e-dex-intelligence`.

### Week 1 — Governance spine

- Day 1–2: Migration 073. Seed authority_rules. Implement tier resolver refactor (§03) WITHOUT enabling it (flag off). Unit tests.
- Day 3–4: Implement manual-vs-orchestrated (§02). Flip flag on for resolver. Smoke test manual runs on a dummy project.
- Day 5: Implement quality-floor veto (§01 §3). Flag on. Smoke test with a deliberately floor-breaching fixture.

### Week 2 — Workflow + hygiene

- Day 6–7: Migration 074 + 075. Implement completion workflow (§04) — DraftPlan + dry-run brief. Chat rendering.
- Day 8: Implement notification fixes (§05). Event-type splitter. Body templates. Timezone consolidation.
- Day 9–10: Implement monitor hygiene (§08). Scaffold loop backoff, README rule fix, gate-validation target-stage check.

### Week 3 — Intelligence

- Day 11–12: Implement calendar intelligence (§09). `plan_project_schedule`, slot math, materialise, cascade shift. Calendar UI plan-ribbon.
- Day 13: Implement credits attribution (§11). Project cost rollup. Dex chat read surfaces.
- Day 14–15: Implement Dex-driven proposals (§10). New tools. UI source filter. Validation chip.

### Week 4 — Hygiene + release

- Day 16–17: Migration 076. Implement coding standards (§06) — OS definition, validators, spec playbook edit.
- Day 18: Implement UI parity (§07). Mobile selector, shared stats, last-session, formatter consolidation.
- Day 19: Migration 077. Implement Dex Guide maintenance (§13). API, UI edit page, Dex-readable.
- Day 20: Smoke tests, docs, merge.

~4 weeks end-to-end for a solo engineer; less with parallelism.

## 5. Smoke test inventory (pre-merge)

Reproduce Gloworm-like scenarios against the new system. All must pass.

1. **Manual run**: click "Run task" on project-detail for a fixture project → decision record shows `ceo_manual`, no veto, no brief.
2. **Complete project**: chat prompt → DraftPlan → approve → 4 tasks run → stage standups fire → completion report written.
3. **Start at time, window**: "Start at 12pm over 6h" → calendar shows 4 blocks back-to-back with correct slot math.
4. **Pin engine**: "Use cursor + composer-2" → specialist accepts, runs pass.
5. **Quality-floor veto**: force a tier-3 on an integration task → veto → CEO prompt → approve higher tier → resumes.
6. **Credits pause**: simulate 0% provider → task paused, CEO prompt, wait/switch/force options.
7. **README rule**: advance build→test → no README task created; advance test→launch → single README created in launch; repeat launch approval → no duplicate.
8. **Gate target-stage**: queue a task in target stage → gate cannot advance; once done+approved, advances.
9. **Scaffold loop**: grow-stage project → no scaffold attempts.
10. **Notification labels**: task status changes produce correctly-labelled events (started/completed; not "blocked").
11. **Dex project review**: "Review project X" → proposals filed with source='dex_project_review'.
12. **Validate proposal from chat**: "Validate Y with Sonnet" → validation_reports row created.
13. **Monitor hygiene**: dex_autonomy_mode='autonomous' + stage approval_mode='manual' → auto-approve does NOT fire; CEO approval queued.
14. **Mobile chat**: engine/model selector visible; per-message stats consistent with desktop.
15. **Timezone**: toast, activity, approvals all render in `default_timezone`; digest schedule uses same.

Each test has a fixture project script; CI runs them before merge.

## 6. Rollback procedure

If Phase E introduces a serious regression post-deploy:

1. **Flag off**: toggle `phase_e.*` flags to revert behaviour to legacy.
2. **Migration rollback** (last-resort; only if flags can't isolate the issue):
   - Migrations are additive-only except one key removal. Rolling back means:
     - Accept the new columns exist (leave them); they're nullable and ignored if code paths are rolled back.
     - Restore `dex_settings['daily_digest_timezone']` from backup if migration 076 ran.
   - Revert code branch to pre-Phase-E main.
3. **Data cleanup** (optional, non-urgent):
   - New rows in `authority_rules`, `credits_daily`, seeded OS definitions can stay; unused.
   - `decision_json` / `engine_used` columns populated on attempts — orphan data, harmless.

Net: flags provide quick revert; DB is forgiving.

## 7. Backward compatibility matrix

Cases that must still work after Phase E ships:

| Case | Works? |
|---|---|
| Legacy `dex_autonomy_mode` (no `autonomy_json`) | ✅ — falls back per §08 |
| Existing `work_queue` rows with no `plan_id` | ✅ — NULL is a valid absence |
| `projects.build_engine` set pre-Phase-E | ✅ — still used in manual cascade; in orchestrated mode tier resolver uses but can override |
| Old notification_preferences rows | ✅ — no required new fields |
| External API consumers (if any) | ✅ — endpoints additive only |
| Existing scheduled jobs running | ✅ — scheduler shape unchanged |

## 8. Telemetry to collect (post-ship)

- Veto rate per specialist/task_type — tunes the floor defaults (Phase 2 learning signal).
- Forecast drift rate — tunes `creditsForecastService` accuracy.
- Validator failure rate per rule — which validators are too strict?
- DraftPlan approve vs. reject vs. cancel ratios — CEO trust signal.
- Time from "start" prompt to first task dispatch — UX metric.

Dashboards in Dex HQ Credits tab + new Telemetry page (light; key counts).

## 9. Acceptance checks

Phase E §12 is done when:

1. All 5 migrations written, tested, reversible.
2. Feature flags wired; individually toggleable from Settings.
3. 15 smoke tests scripted and passing on fixture project.
4. Rollback procedure documented; one dry-run completed.
5. Telemetry dashboards skeleton in place.
6. MEMORY.md updated with Phase E shipped + key links to sub-docs.

## 10. Resolved decisions

- **Additive-only** except one small key removal (consolidates timezone).
- **Feature flags are first-class** — every major behaviour behind one; clean rollback path.
- **4-week rollout sketch** with clear day-by-day milestones.
- **15 smoke tests** pinned as the merge gate.
- **Rollback prefers flag-off over migration revert** — DB is forgiving, code is not.

_Last updated: 2026-04-17_
