-- Phase B 08a §6 — dex_budget_gates
-- Hierarchy: global → project → (innermost task budget_cap_usd in work_queue).
-- Seed row preserves the existing $10/month behaviour from
-- schedulerService.monthlyBudget so nothing regresses when that constant is
-- removed in 08g.
-- Spec: docs/dex/05-safety-and-budget.md §4, docs/dex/08g-budget-gate.md §7

CREATE TABLE IF NOT EXISTS dex_budget_gates (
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

CREATE INDEX IF NOT EXISTS idx_gate_scope ON dex_budget_gates(scope, project_id);

INSERT OR IGNORE INTO dex_budget_gates (id, scope, project_id, dimension, period, limit_value)
VALUES (lower(hex(randomblob(16))), 'global', NULL, 'dollar', 'month', 10.00);
