-- CLI transcript support: summary stored in DB, full log on disk
ALTER TABLE task_run_attempts ADD COLUMN transcript_summary TEXT;
