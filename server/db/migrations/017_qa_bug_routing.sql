-- QA bug routing — per-project setting for what happens when QA finds bugs
-- 'pause'  = pipeline pauses, CEO reviews fix tasks before continuing (default, safe)
-- 'auto'   = fix tasks created and pipeline resumes automatically (hands-off mode)
ALTER TABLE project_stage_settings ADD COLUMN qa_bug_routing TEXT NOT NULL DEFAULT 'pause';

-- Also track QA round number on tasks so re-test tasks are clearly numbered
-- and history of prior QA runs is preserved
ALTER TABLE tasks ADD COLUMN qa_round INTEGER NOT NULL DEFAULT 1;
