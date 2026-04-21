-- L5 — marker column so scheduler/checkPlanGate can tell a QA-generated fix
-- task (allowed to run at an earlier stage than project.stage) apart from a
-- normal task (blocked by stage_already_past). Non-destructive fix for
-- concern #001b — the preferred replacement for the destructive
-- gateService.sendBack path that would otherwise hard-delete forward-stage
-- tasks during a QA block.

ALTER TABLE tasks ADD COLUMN qa_fix_of TEXT REFERENCES tasks(id);
CREATE INDEX IF NOT EXISTS idx_tasks_qa_fix_of ON tasks(qa_fix_of) WHERE qa_fix_of IS NOT NULL;
