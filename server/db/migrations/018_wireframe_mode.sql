-- Per-project wireframe mode for design stage
-- 'off'    = wireframe tasks skipped entirely
-- 'manual' = wireframe runs, pipeline pauses for CEO review (default)
-- 'auto'   = wireframe runs and auto-approves
ALTER TABLE project_stage_settings ADD COLUMN wireframe_mode TEXT NOT NULL DEFAULT 'manual';
