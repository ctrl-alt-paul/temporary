# 10a — Migrations (070–072)

Three migrations for Phase D. Run in order.

---

## 070 — `dex_sessions` expansion

Adds columns to the existing table (created in migration 057). Backfills existing ledger-created rows as `type = 'system'`.

```sql
ALTER TABLE dex_sessions ADD COLUMN type TEXT NOT NULL DEFAULT 'global'
  CHECK(type IN ('global','project','adhoc','system'));
ALTER TABLE dex_sessions ADD COLUMN cli_session_id TEXT;
ALTER TABLE dex_sessions ADD COLUMN engine TEXT;
ALTER TABLE dex_sessions ADD COLUMN model TEXT;
ALTER TABLE dex_sessions ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
ALTER TABLE dex_sessions ADD COLUMN last_active_at TEXT;

-- Backfill: existing rows are internal ledger tracking, not chat sessions
UPDATE dex_sessions SET type = 'system' WHERE type = 'global';

CREATE INDEX IF NOT EXISTS idx_dex_sessions_type ON dex_sessions(type, archived);
```

**Columns after migration:**
id, project_id, started_at, ended_at, title, summary, token_in, token_out, cost_usd, type, cli_session_id, engine, model, archived, last_active_at

---

## 071 — `dex_messages`

Chat message storage for Dex HQ sessions.

```sql
CREATE TABLE IF NOT EXISTS dex_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES dex_sessions(id),
  role TEXT NOT NULL CHECK(role IN ('ceo','dex','system')),
  body TEXT NOT NULL,
  plan_json TEXT,
  operation_json TEXT,
  meta_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_dex_msg_session ON dex_messages(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_dex_msg_plan ON dex_messages(session_id)
  WHERE plan_json IS NOT NULL;
```

**Roles:** `ceo` = user message, `dex` = assistant response, `system` = inline event ("Knox completed auth · 14m · $0.08").

**plan_json:** When Dex proposes a bulk plan, the message has `role = 'system'` and `plan_json` contains the structured plan. Plan tab reads the latest such row.

**meta_json:** Cost, token usage, context rule, operations applied — same pattern as `project_chat_messages.meta_json`.

---

## 072 — `dex_settings` seed (new keys)

Seeds all settings keys that are currently hardcoded in services. Existing keys are untouched (`INSERT OR IGNORE`).

```sql
INSERT OR IGNORE INTO dex_settings (key, value_json) VALUES
  -- General
  ('default_autonomy_mode', '"manual"'),
  ('global_concurrency_cap', '2'),
  ('default_timezone', '"Australia/Brisbane"'),
  -- Agents / Dex HQ chat
  ('dex_chat_engine', '"openclaw"'),
  ('dex_chat_model', 'null'),
  ('dex_global_project_path', 'null'),
  -- Notifications
  ('notification_bundle_window_min', '5'),
  ('notification_poll_unread_sec', '5'),
  ('notification_poll_full_sec', '30'),
  ('notification_poll_active_sec', '2'),
  -- Escalation
  ('escalation_routing', '{"hard":["pulse","approval","telegram","chat"],"soft":["pulse","approval"],"info":["activity"]}'),
  -- Heartbeat
  ('heartbeat_event_poll_sec', '5'),
  ('heartbeat_stall_scan_min', '60'),
  ('heartbeat_reconcile_min', '5'),
  -- Memory
  ('session_summarisation_threshold', '10000'),
  ('notes_compaction_cadence_hours', '24'),
  -- Budget
  ('credits_snapshot_cadence_min', '5'),
  -- Personality
  ('personality_tone', '"neutral"'),
  ('personality_verbosity', '"normal"'),
  ('personality_proactive', '"normal"'),
  -- Persona
  ('persona_prompt', 'null'),
  ('persona_prompt_history', '[]');
```

**Note:** The actual migration file should merge both INSERT blocks above into a single statement. The split here is for readability only.

**31 new keys total.** Combined with 6 existing keys (dex_state, ledger_retention_days, budget_gate_bootstrap_days, danger_zone_allowlist, telegram_chat_id, ps_public_url), total = 37 settings keys. Per-event channel routing lives in `notification_preferences` table (not `dex_settings`).

---

## Pre-existing tables (no migration needed)

These tables/columns already exist from Phase B migrations and are used as-is:

- `dex_project_notes` — migration 060 (id, project_id, body, compacted_from_ids, pinned, created_at)
- `dex_global_notes` — migration 061 (id, body, compacted_from_ids, pinned, created_at)
- `projects.dex_autonomy_mode` — migration 061 (TEXT DEFAULT 'manual')
- `dex_settings` KV table — migration 061 (key, value_json, updated_at)
- `notifications` — migration 067 (full persistent notification store)
- `notification_preferences` — migration 068 (preference cascade)

---

## Rollback notes

- 070: SQLite ALTER TABLE ADD COLUMN is not reversible without table rebuild. For rollback, create new table without added columns, copy data, drop old, rename.
- 071: `DROP TABLE IF EXISTS dex_messages; DROP INDEX IF EXISTS idx_dex_msg_session; DROP INDEX IF EXISTS idx_dex_msg_plan;`
- 072: `DELETE FROM dex_settings WHERE key IN ('default_autonomy_mode', ...);` — list all 20 keys.

_Last updated: 2026-04-16_
