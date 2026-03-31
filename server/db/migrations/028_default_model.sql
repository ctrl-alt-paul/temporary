-- Project-level default model: persists the model chosen alongside build_engine
ALTER TABLE projects ADD COLUMN default_model TEXT;
