-- Phase B follow-up — normalise agent_config engine names to match
-- server/constants/engines.js (claude-code / codex / cursor / openclaw).
-- The initial seed in 056 used '-cli' suffixes that don't exist in the
-- engine registry. This migration rewrites tiers_json for existing rows.
-- Idempotent: no-op on fresh installs where 056 already has correct names,
-- because REPLACE() on an already-correct string returns it unchanged.

UPDATE agent_config
SET tiers_json = REPLACE(REPLACE(REPLACE(tiers_json,
  'claude-code-cli', 'claude-code'),
  'codex-cli',       'codex'),
  'cursor-cli',      'cursor'),
    updated_at = datetime('now')
WHERE tiers_json LIKE '%-cli%';
