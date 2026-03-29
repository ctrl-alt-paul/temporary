-- Per-stage engine and model overrides (extends existing project_stage_settings)
ALTER TABLE project_stage_settings ADD COLUMN engine_override TEXT;
ALTER TABLE project_stage_settings ADD COLUMN model_engine_override TEXT;
