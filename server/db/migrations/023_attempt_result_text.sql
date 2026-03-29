-- Store each attempt's CLI result text for tabbed review
ALTER TABLE task_run_attempts ADD COLUMN result_text TEXT;
