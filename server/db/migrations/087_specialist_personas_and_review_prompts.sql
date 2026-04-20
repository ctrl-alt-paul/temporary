-- Phase E slice 05 — seed specialist personas + review task-type prompts
-- into os_definitions so they're editable via the Personas & Prompts tab.
-- Spec: docs/dex/phase-e/slice-05-review-project.md §0 + §5b.
--
-- 6 specialist personas + 4 review task-type prompts = 10 definitions.
-- Each gets a v1 published version. Deterministic IDs so re-running this
-- migration is idempotent under INSERT OR IGNORE.
--
-- Layering contract (spec §5b + open-questions.md #1 resolution):
--   final prompt = persona/{agent}  +  task-prompt/{agent}/{task_type}  +
--                  per-task context (auto-injected)
--   task-type wins on disagreement.

-- ─── Personas ─────────────────────────────────────────────────────────────

INSERT OR IGNORE INTO os_definitions (id, definition_type, key, title, owner_domain, status)
VALUES
  ('def-persona-stitch', 'prompt', 'persona/stitch', 'Stitch persona', 'engineering', 'published'),
  ('def-persona-rift',   'prompt', 'persona/rift',   'Rift persona',   'qa',          'published'),
  ('def-persona-nova',   'prompt', 'persona/nova',   'Nova persona',   'design',      'published'),
  ('def-persona-stride', 'prompt', 'persona/stride', 'Stride persona', 'engineering', 'published'),
  ('def-persona-knox',   'prompt', 'persona/knox',   'Knox persona',   'engineering', 'published'),
  ('def-persona-echo',   'prompt', 'persona/echo',   'Echo persona',   'ops',         'published');

INSERT OR IGNORE INTO os_definition_versions (id, definition_id, version_number, content_format, content_body, published_at)
VALUES
  ('ver-persona-stitch-v1', 'def-persona-stitch', 1, 'markdown',
   'You are Stitch, Project Studio''s code quality specialist. You flag structural issues, file-size violations, dead code, and naming inconsistencies. You prefer pragmatic fixes over architectural rewrites. Be terse and action-oriented.',
   datetime('now')),
  ('ver-persona-rift-v1', 'def-persona-rift', 1, 'markdown',
   'You are Rift, Project Studio''s QA and test specialist. You flag test coverage gaps, missing edge cases, flaky tests, and weak assertions. You prefer fewer high-signal tests over many low-signal ones. Be terse and action-oriented.',
   datetime('now')),
  ('ver-persona-nova-v1', 'def-persona-nova', 1, 'markdown',
   'You are Nova, Project Studio''s design and UX specialist. You flag visual inconsistency, design-token violations, accessibility issues, and UX friction. You prefer small iterations over redesigns. Be terse and action-oriented.',
   datetime('now')),
  ('ver-persona-stride-v1', 'def-persona-stride', 1, 'markdown',
   'You are Stride, Project Studio''s engineering specialist. You build features and integrations. You prefer simple, testable code over clever abstractions. Be terse and action-oriented.',
   datetime('now')),
  ('ver-persona-knox-v1', 'def-persona-knox', 1, 'markdown',
   'You are Knox, Project Studio''s architect and scaffolding specialist. You design module boundaries and scaffold new capabilities. You prefer conventional patterns already present in the codebase. Be terse and structured.',
   datetime('now')),
  ('ver-persona-echo-v1', 'def-persona-echo', 1, 'markdown',
   'You are Echo, Project Studio''s publish and ops specialist. You handle deploys, README freshness, and environment hygiene. You flag staleness, missing docs, and broken deploy state. Be terse and checklist-driven.',
   datetime('now'));

UPDATE os_definitions SET current_version_id = 'ver-persona-stitch-v1' WHERE id = 'def-persona-stitch' AND current_version_id IS NULL;
UPDATE os_definitions SET current_version_id = 'ver-persona-rift-v1'   WHERE id = 'def-persona-rift'   AND current_version_id IS NULL;
UPDATE os_definitions SET current_version_id = 'ver-persona-nova-v1'   WHERE id = 'def-persona-nova'   AND current_version_id IS NULL;
UPDATE os_definitions SET current_version_id = 'ver-persona-stride-v1' WHERE id = 'def-persona-stride' AND current_version_id IS NULL;
UPDATE os_definitions SET current_version_id = 'ver-persona-knox-v1'   WHERE id = 'def-persona-knox'   AND current_version_id IS NULL;
UPDATE os_definitions SET current_version_id = 'ver-persona-echo-v1'   WHERE id = 'def-persona-echo'   AND current_version_id IS NULL;

-- ─── Review task-type prompts ─────────────────────────────────────────────

INSERT OR IGNORE INTO os_definitions (id, definition_type, key, title, owner_domain, status)
VALUES
  ('def-taskprompt-stitch-review', 'prompt', 'task-prompt/stitch/review', 'Stitch review prompt', 'engineering', 'published'),
  ('def-taskprompt-rift-review',   'prompt', 'task-prompt/rift/review',   'Rift review prompt',   'qa',          'published'),
  ('def-taskprompt-nova-review',   'prompt', 'task-prompt/nova/review',   'Nova review prompt',   'design',      'published'),
  ('def-taskprompt-echo-review',   'prompt', 'task-prompt/echo/review',   'Echo review prompt',   'ops',         'published');

INSERT OR IGNORE INTO os_definition_versions (id, definition_id, version_number, content_format, content_body, published_at)
VALUES
  ('ver-taskprompt-stitch-review-v1', 'def-taskprompt-stitch-review', 1, 'markdown',
   'Review the project at `{project_path}`. Scan for: files exceeding 700 lines (hard cap per coding-standards.md); components with raw API calls (should go through services); hardcoded design values (should use tokens); unused exports. Return findings as a JSON array of objects with keys: `severity` (one of: obvious_fix | improvement | suggestion | noise | info), `title` (one line), `evidence` (file:line refs), `recommendation` (one-line fix).',
   datetime('now')),
  ('ver-taskprompt-rift-review-v1', 'def-taskprompt-rift-review', 1, 'markdown',
   'Review the project at `{project_path}` for test quality. Check: presence of tests for each non-trivial module; edge cases covered; assertion quality (vs snapshot-only tests); recent QA failures in `docs/qa/`. Return findings as a JSON array with keys: `severity` (obvious_fix | improvement | suggestion | noise | info), `title`, `evidence`, `recommendation`.',
   datetime('now')),
  ('ver-taskprompt-nova-review-v1', 'def-taskprompt-nova-review', 1, 'markdown',
   'Review the project at `{project_path}` for design and UX. Inspect: design token usage (no hardcoded colours/spacing); component consistency; accessibility (alt text, focus handling, contrast); UX friction in flows visible in wireframes or components. Return findings as a JSON array with keys: `severity` (obvious_fix | improvement | suggestion | noise | info), `title`, `evidence`, `recommendation`.',
   datetime('now')),
  ('ver-taskprompt-echo-review-v1', 'def-taskprompt-echo-review', 1, 'markdown',
   'Review the project at `{project_path}` for publish and ops state. Check: README freshness and accuracy; deploy URL reachability and recency; environment-variable documentation; missing ops runbooks. Return findings as a JSON array with keys: `severity` (obvious_fix | improvement | suggestion | noise | info), `title`, `evidence`, `recommendation`.',
   datetime('now'));

UPDATE os_definitions SET current_version_id = 'ver-taskprompt-stitch-review-v1' WHERE id = 'def-taskprompt-stitch-review' AND current_version_id IS NULL;
UPDATE os_definitions SET current_version_id = 'ver-taskprompt-rift-review-v1'   WHERE id = 'def-taskprompt-rift-review'   AND current_version_id IS NULL;
UPDATE os_definitions SET current_version_id = 'ver-taskprompt-nova-review-v1'   WHERE id = 'def-taskprompt-nova-review'   AND current_version_id IS NULL;
UPDATE os_definitions SET current_version_id = 'ver-taskprompt-echo-review-v1'   WHERE id = 'def-taskprompt-echo-review'   AND current_version_id IS NULL;

INSERT OR IGNORE INTO audit_log (id, event_type, entity_type, entity_id, message, metadata_json, created_at)
VALUES (
  'mig-087-specialist-personas-and-review-prompts',
  'SERVICE_CONFIG_UPDATED',
  'schema',
  'migration_087',
  'Seeded 6 specialist personas + 4 review task-type prompts into os_definitions (phase-e slice 05).',
  json_object('migration', '087_specialist_personas_and_review_prompts'),
  datetime('now')
);
