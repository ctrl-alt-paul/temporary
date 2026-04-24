-- L10 — seed orphan reconcile tick settings.
--
-- orphan_reconcile_supervised_cooldown_min: how long the reconcile tick
-- waits before re-proposing a completion plan for a supervised project it
-- already proposed for. Scoped by actor='dex-reconcile' so CEO or QA-routing
-- proposals on the same project don't suppress the detector.
--
-- orphan_reconcile_resurface_h: max-suppression TTL for the in-memory
-- last-orphan-hash Map. Even when the orphan set hasn't changed, re-emit
-- the heartbeat note + ORPHAN_TASKS_DETECTED notification every N hours so
-- stuck orphans can't decay into silence.
INSERT OR REPLACE INTO dex_settings (key, value_json, updated_at)
VALUES
  ('orphan_reconcile_supervised_cooldown_min', '60', datetime('now')),
  ('orphan_reconcile_resurface_h', '24', datetime('now'));
