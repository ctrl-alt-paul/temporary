-- Runtime config: JSON column for service configuration (ports, systemd, nginx state)
-- Static projects: runtime_config is NULL
-- Service projects: JSON with services array
ALTER TABLE projects ADD COLUMN runtime_config TEXT;
