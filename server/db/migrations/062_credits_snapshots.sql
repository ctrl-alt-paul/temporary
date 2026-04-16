-- Phase B 08a §5 — credits_snapshots
-- 5-minute time-series for credits/utilisation across providers. Backs the
-- forecast service that drives the budget gate.
-- Spec: docs/dex/05-safety-and-budget.md §2.1, docs/dex/08g-budget-gate.md §2

CREATE TABLE IF NOT EXISTS credits_snapshots (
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

CREATE INDEX IF NOT EXISTS idx_snap_provider_time ON credits_snapshots(provider, captured_at);
CREATE INDEX IF NOT EXISTS idx_snap_window ON credits_snapshots(provider, window_label, captured_at);
