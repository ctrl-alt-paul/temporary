# 08a — Migrations

**Scope:** All SQL migrations Phase B ships: 056 `agent_config`, 057 `dex_sessions`, 058 `audit_log` ledger extension, 060 `dex_project_notes`, 061 `dex_global_notes` + `projects.dex_autonomy_mode`, 062 `credits_snapshots`, 063 `dex_budget_gates`. Ordering, seeds, rollback notes.

Migrations 060 + 061 were originally allocated to spec 02 (Dex HQ) but pulled forward into Phase B to support Dex's self-memory endpoints in 08f. The tables are tiny and have no downstream deps; pulling them forward doesn't complicate Phase B.2 later.

Migration 059 (`dex_messages`) and 064–065 (notifications) remain allocated to their originating specs. Phase B leaves those numbers reserved.

---

## 1. Ordering invariants

- **056 must precede 058.** The toolbelt reads `agent_config.max_parallel_sessions` at startup; existing fallback default (2) works if table is missing, but the spec assumes it exists. More importantly, 058's ledger stores `actor='sub-agent:knox'` referencing agent_config keys; OK if table comes after.
- **057 must precede 058.** 058 adds `audit_log.session_id TEXT REFERENCES dex_sessions(id)`. SQLite does not enforce FK at ADD COLUMN time, but we want the target table to exist so queries don't silently return stale-schema errors later.
- **062, 063 independent of 056–058.** Spec 05 budget tables can land in any order relative to the ledger. Placed after for logical grouping.

## 2. Migration 056 — `agent_config`

```sql
-- 056_agent_config.sql
CREATE TABLE agent_config (
  agent_key TEXT PRIMARY KEY,              -- 'dex' | 'rift' | 'nova' | 'knox' | 'stitch' | 'stride' | 'echo'
  enabled INTEGER NOT NULL DEFAULT 1,
  max_parallel_sessions INTEGER NOT NULL DEFAULT 2,
  tiers_json TEXT NOT NULL,                -- JSON array of { tier, engine, model } — see spec 01 §9
  task_type_caps_json TEXT NOT NULL DEFAULT '{}',  -- JSON object: { task_type: max_tier_allowed }
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
```

Seeds (one row per sub-agent, values from spec 01 §3):

- `dex`: tiers `[{1, claude-code-cli, opus}, {2, openclaw, codex-5.4}]`, caps `{}`
- `rift`: tiers `[{1, claude-code-cli, opus}, {2, openclaw, codex-5.4}, {3, openclaw, minimax-2.7}]`, caps `{spec:1, task-sizing:2, assessment:1}`
- `nova`: tiers `[{1, claude-code-cli, sonnet}, {2, codex-cli, null}, {3, cursor-cli, composer-2}]`, caps `{}`
- `knox`: tiers `[{1, claude-code-cli, opus}, {2, codex-cli, null}, {3, cursor-cli, composer-2}]`, caps `{scaffolding:2, feature:1, integration:1}`
- `stitch`: tiers `[{1, claude-code-cli, sonnet}, {2, codex-cli, null}, {3, cursor-cli, composer-2}]`, caps `{}`
- `stride`: tiers `[{1, claude-code-cli, sonnet}, {2, codex-cli, null}, {3, openclaw, codex-5.4}]`, caps `{deploy:2, readme:2, launch-copy:3}`
- `echo`: tiers `[{1, openclaw, codex-5.4}, {2, openclaw, minimax-2.7}, {3, claude-code-cli, sonnet}]`, caps `{}`

Rollback: `DROP TABLE agent_config;` — no data hazard because no code reads it before 056 lands.

## 3. Migration 057 — `dex_sessions`

Minimal table shape; spec 02 defines the full structure, but Phase B only needs the id + basics for audit_log FK resolution.

```sql
-- 057_dex_sessions.sql
CREATE TABLE dex_sessions (
  id TEXT PRIMARY KEY,                     -- UUID
  project_id TEXT REFERENCES projects(id), -- null for cross-project Dex sessions
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  ended_at TEXT,
  title TEXT,
  summary TEXT,                            -- Dex-written session summary when closed
  token_in INTEGER DEFAULT 0,
  token_out INTEGER DEFAULT 0,
  cost_usd REAL DEFAULT 0
);
CREATE INDEX idx_dex_sessions_project ON dex_sessions(project_id, started_at);
CREATE INDEX idx_dex_sessions_open ON dex_sessions(ended_at) WHERE ended_at IS NULL;
```

No seed. Sessions are created at runtime when Dex HQ opens a new chat.

Rollback: need to also drop the FK column from `audit_log` added in 058 — see §4 rollback notes.

## 4. Migration 058 — `audit_log` ledger extension

Thirteen nullable columns + three indexes. All existing `logAudit()` callsites continue to work because every new column is nullable.

```sql
-- 058_audit_log_ledger.sql
ALTER TABLE audit_log ADD COLUMN actor TEXT;
ALTER TABLE audit_log ADD COLUMN tool_name TEXT;
ALTER TABLE audit_log ADD COLUMN input_json TEXT;
ALTER TABLE audit_log ADD COLUMN output_json TEXT;
ALTER TABLE audit_log ADD COLUMN before_snapshot TEXT;
ALTER TABLE audit_log ADD COLUMN after_snapshot TEXT;
ALTER TABLE audit_log ADD COLUMN compensating_action TEXT;
ALTER TABLE audit_log ADD COLUMN parent_action_id TEXT REFERENCES audit_log(id);
ALTER TABLE audit_log ADD COLUMN reverted_by_action_id TEXT REFERENCES audit_log(id);
ALTER TABLE audit_log ADD COLUMN reverted_at TEXT;
ALTER TABLE audit_log ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE audit_log ADD COLUMN session_id TEXT REFERENCES dex_sessions(id);
ALTER TABLE audit_log ADD COLUMN severity TEXT;
CREATE INDEX idx_audit_parent ON audit_log(parent_action_id);
CREATE INDEX idx_audit_actor ON audit_log(actor);
CREATE INDEX idx_audit_tool ON audit_log(tool_name);
CREATE INDEX idx_audit_reverted ON audit_log(reverted_by_action_id) WHERE reverted_by_action_id IS NOT NULL;
```

**FK enforcement note:** SQLite's `PRAGMA foreign_keys = ON` is set in `server/db/sqlite.js`. Because these are `ALTER TABLE ADD COLUMN` rather than a new table definition, the FK metadata is still registered — deleting a `dex_sessions` row will fail if any `audit_log.session_id` points at it. This is the desired behaviour; sessions are never deleted in normal operation (they close via `ended_at`).

Rollback: SQLite does not support `ALTER TABLE DROP COLUMN` before 3.35. Migration rollback script must:
1. Create `audit_log_old` with original 8 columns
2. `INSERT INTO audit_log_old SELECT id, event_type, entity_type, entity_id, project_id, message, metadata_json, created_at FROM audit_log;`
3. `DROP TABLE audit_log;`
4. `ALTER TABLE audit_log_old RENAME TO audit_log;`
5. Re-create indexes.

Verify SQLite version in prod before relying on simpler DROP COLUMN. (Our `better-sqlite3` builds bundle 3.44+, so modern DROP COLUMN is available, but rollback script should assume worst-case.)

## 4a. Migration 060 — `dex_project_notes`

Pulled forward from spec 02 because 08f's Dex memory endpoints need it.

```sql
-- 060_dex_project_notes.sql
CREATE TABLE dex_project_notes (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  body TEXT NOT NULL,
  compacted_from_ids TEXT,                 -- JSON array when this note is a compaction
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_dex_pnotes_project ON dex_project_notes(project_id, created_at);
```

No seed. Rollback: straightforward `DROP TABLE`.

## 4b. Migration 061 — `dex_global_notes` + `projects.dex_autonomy_mode`

```sql
-- 061_dex_global_notes_and_autonomy_mode.sql
CREATE TABLE dex_global_notes (
  id TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  compacted_from_ids TEXT,
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_dex_gnotes_time ON dex_global_notes(created_at);

ALTER TABLE projects ADD COLUMN dex_autonomy_mode TEXT NOT NULL DEFAULT 'manual'
  CHECK (dex_autonomy_mode IN ('manual','supervised','autonomous','continuous'));
```

Existing projects get `'manual'` by default — no behaviour change. Phase B keeps everything at manual or supervised; autonomous/continuous unlock in later phases.

Also creates the key-value settings store used by 08h (STOP state, Danger Zone allowlist) and 08g (bootstrap flag). `runtime_config` in the existing schema is a `projects` *column* holding service config JSON — not a KV table — so Phase B needs its own:

```sql
CREATE TABLE dex_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Seed defaults
INSERT INTO dex_settings (key, value_json) VALUES ('dex_state', 'null');
INSERT INTO dex_settings (key, value_json) VALUES ('ledger_retention_days', '90');
INSERT INTO dex_settings (key, value_json) VALUES ('budget_gate_bootstrap_days', '7');
INSERT INTO dex_settings (key, value_json) VALUES ('danger_zone_allowlist',
  '{"global":{"delete_task":false,"reset_task":false,"publish_definition_version":false,"revert_definition":false,"approve_proposal":false,"create_project_from_brief":false},"projects":{},"never_allowlistable":["approve_gate","send_back_stage"]}');
```

Rollback: `DROP TABLE dex_global_notes; DROP TABLE dex_settings;` plus `ALTER TABLE projects DROP COLUMN dex_autonomy_mode;` (SQLite 3.35+).

## 5. Migration 062 — `credits_snapshots`

Per spec 05 §2.1 (corrected types):

```sql
-- 062_credits_snapshots.sql
CREATE TABLE credits_snapshots (
  id TEXT PRIMARY KEY,
  captured_at TEXT NOT NULL,
  provider TEXT NOT NULL,
  window_label TEXT,
  utilization_pct REAL,
  resets_at TEXT,
  balance_usd REAL,
  cost_usd_today REAL,
  currency TEXT DEFAULT 'USD',
  raw_json TEXT,
  fetch_ok INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_snap_provider_time ON credits_snapshots(provider, captured_at);
CREATE INDEX idx_snap_window ON credits_snapshots(provider, window_label, captured_at);
```

No seed. Writer cron starts populating on first tick after migration runs.

## 6. Migration 063 — `dex_budget_gates`

Per spec 05 §4.1 (corrected types) + seed row to preserve existing `monthlyBudget` behaviour:

```sql
-- 063_dex_budget_gates.sql
CREATE TABLE dex_budget_gates (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  project_id TEXT REFERENCES projects(id),
  dimension TEXT NOT NULL,
  period TEXT NOT NULL,
  provider TEXT,
  window_label TEXT,
  limit_value REAL NOT NULL,
  warn_pct INTEGER NOT NULL DEFAULT 70,
  throttle_pct INTEGER NOT NULL DEFAULT 85,
  stop_pct INTEGER NOT NULL DEFAULT 95,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_gate_scope ON dex_budget_gates(scope, project_id);

INSERT INTO dex_budget_gates (id, scope, project_id, dimension, period, limit_value)
VALUES (lower(hex(randomblob(16))), 'global', NULL, 'dollar', 'month', 10.00);
```

The `randomblob` approach for UUID generation is fine for seed data; application-level inserts use `randomUUID()` from `node:crypto`.

## 7. Test plan (migrations)

- New unit test: `server/db/__tests__/migrations.test.js` — runs each migration against a fresh in-memory db, asserts schema shape via `PRAGMA table_info`.
- Assert idempotency: running the migrator twice is a no-op. The existing `runMigrations()` in `server/db/sqlite.js` tracks applied files in a `migrations` table (note: `migrations`, not `schema_migrations`) and tolerates `duplicate column` errors so partial re-applies don't break.
- Assert FK enforcement: insert an `audit_log` row with `session_id = 'nonexistent'` → must fail with FK constraint error (confirms FK wiring survived the ALTER TABLE).

## 8. Reserved numbers

- 059 `dex_messages` (spec 02 Dex HQ, not yet shipped)
- 065 open (reserved for Dex HQ follow-ups)
- 067 `notifications` (spec 06 — reallocated from 064; see §9)
- 068 `notification_preferences` (spec 06)

## 9. Actual migration numbers after Phase B build

The original allocation in `00-index.md` has been superseded. Ground truth:

| # | File (in repo) | Source |
|---|---|---|
| 056 | `056_agent_config.sql` | 08a §2 |
| 057 | `057_dex_sessions.sql` | 08a §3 |
| 058 | `058_audit_log_ledger.sql` | 08a §4 |
| 060 | `060_dex_project_notes.sql` | 08a §4a |
| 061 | `061_dex_global_notes_settings.sql` | 08a §4b |
| 062 | `062_credits_snapshots.sql` | 08a §5 |
| 063 | `063_dex_budget_gates.sql` | 08a §6 |
| 064 | `064_agent_config_engine_names.sql` | Phase B Stage 2.2 fix |
| 066 | `066_dex_monitors.sql` | Phase B.3 monitor subsystem |

Notable: 059 + 065 are skipped (reserved for later specs). 064 is **not** the spec 06 notifications table — that slot is taken by the `agent_config` engine-name normalisation added during Stage 2.2 when the audit surfaced a collision between `claude-code-cli` seeds and the `VALID_ENGINES` constants. Spec 06's notifications migration moves to 067/068 when that work starts.
