-- Seed the validation binding that lets the definition-driven validation
-- executor run against every task_execution attempt. Before this row,
-- `validation/task-completion` was an orphan definition with zero bindings,
-- so osValidationExecutor.resolveDefinition() via binding_query never
-- returned it and nothing ever wrote to os_validation_results.
--
-- The binding is intentionally universal:
--   - binding_type='task_execution'  — matches every task attempt
--   - all scope dimensions NULL       — lowest specificity (priority 1)
--
-- This means a task-type-specific validation binding added later will
-- always beat this one; the cross-cutting validation is the fallback.
--
-- We use a deterministic UUID so the seed is idempotent (ON CONFLICT
-- does nothing if a reseed happens).

INSERT OR IGNORE INTO os_bindings (
  id, definition_id, binding_type,
  department_id, stage, task_type, runtime_type, engine_type, project_id,
  priority, active, created_at, updated_at
)
SELECT
  'seed-bind-task-completion-0001',
  d.id,
  'task_execution',
  NULL, NULL, NULL, NULL, NULL, NULL,
  1,
  1,
  datetime('now'),
  datetime('now')
FROM os_definitions d
WHERE d.key = 'validation/task-completion'
  AND d.definition_type = 'validation';
