-- CLI Engine support: per-project build engine + per-task engine and model overrides
ALTER TABLE projects ADD COLUMN build_engine TEXT NOT NULL DEFAULT 'openclaw';
ALTER TABLE tasks ADD COLUMN engine_override TEXT;
ALTER TABLE tasks ADD COLUMN model_override TEXT;
