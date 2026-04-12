-- Store the selected review type on review sessions so the prompt builder
-- uses the right focused prompt on session resume.
ALTER TABLE project_chat_sessions ADD COLUMN review_type TEXT DEFAULT 'full';
