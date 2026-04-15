-- Phase B 08a §2 — agent_config table
-- Stores per-sub-agent tier ladders and concurrency caps. Read by the Dex
-- toolbelt (max_parallel_sessions) and sub-agent invocation (tier resolution).
-- Spec: docs/dex/01-agents-and-tiers.md, docs/dex/08b-agent-config.md

CREATE TABLE IF NOT EXISTS agent_config (
  agent_key TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1,
  max_parallel_sessions INTEGER NOT NULL DEFAULT 2,
  tiers_json TEXT NOT NULL,
  task_type_caps_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Seed: one row per sub-agent. Values from spec 01 §3 tier tables.
INSERT OR IGNORE INTO agent_config (agent_key, tiers_json, task_type_caps_json) VALUES
  ('dex',
    '[{"tier":1,"engine":"claude-code-cli","model":"opus"},{"tier":2,"engine":"openclaw","model":"codex-5.4"}]',
    '{}'),
  ('rift',
    '[{"tier":1,"engine":"claude-code-cli","model":"opus"},{"tier":2,"engine":"openclaw","model":"codex-5.4"},{"tier":3,"engine":"openclaw","model":"minimax-2.7"}]',
    '{"spec":1,"task-sizing":2,"assessment":1}'),
  ('nova',
    '[{"tier":1,"engine":"claude-code-cli","model":"sonnet"},{"tier":2,"engine":"codex-cli","model":null},{"tier":3,"engine":"cursor-cli","model":"composer-2"}]',
    '{}'),
  ('knox',
    '[{"tier":1,"engine":"claude-code-cli","model":"opus"},{"tier":2,"engine":"codex-cli","model":null},{"tier":3,"engine":"cursor-cli","model":"composer-2"}]',
    '{"scaffolding":2,"feature":1,"integration":1}'),
  ('stitch',
    '[{"tier":1,"engine":"claude-code-cli","model":"sonnet"},{"tier":2,"engine":"codex-cli","model":null},{"tier":3,"engine":"cursor-cli","model":"composer-2"}]',
    '{}'),
  ('stride',
    '[{"tier":1,"engine":"claude-code-cli","model":"sonnet"},{"tier":2,"engine":"codex-cli","model":null},{"tier":3,"engine":"openclaw","model":"codex-5.4"}]',
    '{"deploy":2,"readme":2,"launch-copy":3}'),
  ('echo',
    '[{"tier":1,"engine":"openclaw","model":"codex-5.4"},{"tier":2,"engine":"openclaw","model":"minimax-2.7"},{"tier":3,"engine":"claude-code-cli","model":"sonnet"}]',
    '{}');
