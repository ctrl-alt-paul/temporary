# Parser / Marker Contract Reference

Detailed reference for every parser/marker contract in the system. This doc exists because these contracts are the most fragile part of the OS — a mismatch between what a playbook promises and what a parser expects causes silent failures.

## 1. TASK_COMPLETE

**Marker:** `<!--TASK_COMPLETE-->`

**Defined in:** every department's `common.md` playbook

**Parsed by:** `server/services/taskRunnerService.js`
- constant: `TASK_COMPLETE_MARKER = '<!--TASK_COMPLETE-->'`
- detection: `result.text.includes(TASK_COMPLETE_MARKER)`

**Contract:**
- must appear on its own line at end of agent response
- response before marker must be a short summary (< 500 words for engineering)
- marker is stripped before deliverable storage

**Failure protocol (nudge):**
- if missing after stream ends, check history
- nudge up to `MAX_NUDGES = 2` times
- nudge prompt: "Your previous response did not complete. Please continue and finish the task. Remember: write your deliverable to disk, then respond with a short summary ending with `<!--TASK_COMPLETE-->` on its own line."
- hard timeout: `TASK_TIMEOUT_MS = 30 * 60 * 1000` (30 min)
- stall check interval: 2 minutes; stall threshold: 5 min inactivity

**CLI variant:** `buildCliTaskPrompt()` in `taskPromptBuilder.js` strips TASK_COMPLETE instructions for CLI execution (line ~354)

## 2. TASK_PLAN

**Marker:** `<!--TASK_PLAN ... TASK_PLAN-->`

**Defined in:** `docs/project-studio/playbooks/product/spec.md`

**Parsed by:** `server/services/planService.js` → `parseTaskPlan()` (lines ~143-163)

**Expected JSON shape:**
```json
{
  "runtime_type": "static|service|node|python|none",
  "recommended_engine": "openclaw|claude-code|cursor",
  "services": [{ "name": "", "directory": "", "startCommand": "" }],
  "tasks": [{ "title": "", "type": "", "department_id": "", "stage": "", "priority": "", "description": "" }],
  "skipped_stages": { "design": false, "build": false, "test": false, "launch": false }
}
```

**Side effects on parse:** `createTasksFromPlan()` (lines ~170-306):
- creates task records with sort_order from array index
- calls `serviceConfigService.configureProjectServices()` for service projects
- triggers port allocation via `portService.allocatePorts()`
- stores `runtime_config` JSON on project record

## 3. PROJECT_META

**Marker:** `<!--PROJECT_META ... PROJECT_META-->`

**Defined in:** `docs/project-studio/playbooks/engineering/assessment.md`

**Parsed by:** `server/services/planService.js` → `parseProjectMeta()` (lines ~89-106)

**Expected JSON shape:**
```json
{
  "tech_stack": ["react", "node"],
  "runtime_type": "static|service",
  "description": "...",
  "entry_points": ["src/index.js"],
  "test_command": "npm test"
}
```

**Side effects:** `applyProjectMeta()` (lines ~111-134) updates project record fields.

## 4. BUG_FIXES

**Marker:** `<!--BUG_FIXES ... BUG_FIXES-->`

**Defined in:** `docs/project-studio/playbooks/qa/common.md` (lines ~34-48)

**Parsed by:** `server/services/qaBugRoutingService.js`

**Expected JSON shape:**
```json
[
  {
    "title": "Fix: ...",
    "department_id": "engineering",
    "priority": "high|medium|low|critical",
    "description": "..."
  }
]
```

**Side effects:** creates engineering tasks from bug reports, routing governed by stage setting `qa_bug_routing` (pause / auto).

## 5. QA Recommendation

**Marker:** `Recommendation: Ship ✅ / Fix Required 🟡 / Block 🔴`

**Defined in:** `docs/project-studio/playbooks/qa/common.md` and `qa/test-report.md`

**Parsed by:** `server/services/qaBugRoutingService.js`

**Contract:** QA agent must include one of the three recommendation levels. Used to determine gate readiness.

## 6. Canvas extraction tags (Ideas Lab)

**Marker format:**
```
<!--canvas:extract
section: <section>
action: add|update|remove
content: <insight text>
priority: must|should|could
severity: high|medium|low
blocking: true|false
rationale: <reason>
source: <msg_id>
-->
```

**Defined in:** `server/prompts/ideasLabPromptBuilder.js` (lines ~35-46)

**Parsed by:** `server/services/canvasExtractor.js` → `parseCanvasExtractions()`
- regex: `/<!--canvas:extract\s*\n([\s\S]*?)-->/g`
- returns: `{ displayText, extractions: [{ section, action, content, priority?, severity?, blocking, rationale?, sourceMessageId }] }`

**Required fields:** section, content. Default action: `add`.

**Valid sections:** name, description, problem, users, features, design, tech, scale, monetisation, competitive, constraints, risks, metrics, decisions, questions

**Storage:** `canvas_items` table

## 7. Project chat extraction tags

**Marker format:**
```
<!--ps:extract
section: <section>
action: add|update|remove
content: <JSON or text>
-->
```

**Defined in:** `server/prompts/projectChatPromptBuilder.js` (embedded in system prompt)

**Parsed by:** `server/services/projectChatExtractor.js` → `parseProjectChatExtractions()`
- regex: `/<!--ps:extract\s*\n([\s\S]*?)-->/g`

**Valid sections:** proposed_tasks, task_changes, removals, brief_changes, decisions, questions

**Content rules per section:**
- `proposed_tasks`: must be valid JSON with `title` (required), optional: stage, priority (default "medium"), description, sort_order, schedule
- `task_changes`: JSON with `task_id` + `updates` object or `sort_order` number
- `removals`: task_id reference
- `brief_changes`, `decisions`, `questions`: plain text

**Storage:** `project_chat_canvas` table → applied transactionally via `canvasApplyService.js`

**Apply side effects:**
- task CRUD in single transaction
- canvas items marked with `applied_at`
- system context refresh injected into next message

## 8. Acceptance criteria parsing

**Pattern:** section heading `**Acceptance criteria:**` followed by bullet points

**Parsed by:** `server/services/validationService.js` → `parseAcceptanceCriteria(description)`
- regex: `/\*\*Acceptance criteria:\*\*([\s\S]*?)(?=\n\*\*[A-Z]|$)/i`
- returns array of criteria strings

**Contract:** task descriptions using the mandatory format (What to build / Acceptance criteria / Primary files / Out of scope / Dependencies) enable structured validation. Unstructured descriptions get advisory-only checks.

## 9. File path extraction

**Parsed by:** `orchestratorService.js` during `createDeliverable()`

**Contract:** extracts file paths from agent response text via regex. Stored in `task_deliverables.files_json` as JSON array of `{ path, action }`.

## 10. Manual work parsing

**File:** `.ps-manual-work.md`

**Parsed by:** `server/services/manualWorkService.js` + `server/services/pipelineExecutor.js`

**Contract:** git commits not prefixed with `[task]`, `[gate]`, `[system]`, or `[manual]` are detected as manual work. Creates retroactive task records.

## 11. Structured response schema (Project Chat)

**File:** `server/services/projectChatSchema.json`

**Contract:** when project chat runs in structured response mode (vs streaming), the LLM must return JSON matching this schema:
```json
{
  "reply": "conversational response",
  "operations": [
    {
      "op": "add_task|remove_task|edit_task|reorder|add_decision|add_question|brief_change",
      "task_id": "...",
      "title": "...",
      "description": "...",
      "stage": "...",
      "priority": "...",
      "sort_order": 0,
      "updates": {},
      "reason": "...",
      "content": "..."
    }
  ]
}
```

## Fragility map

| Contract | Defined where | Parsed where | Side effects | Failure mode |
|---|---|---|---|---|
| TASK_COMPLETE | playbook common.md | taskRunnerService | task status transition | task appears stuck, nudge loop |
| TASK_PLAN | product/spec.md | planService | task creation, service config | no downstream tasks created |
| PROJECT_META | engineering/assessment.md | planService | project metadata update | stale project config |
| BUG_FIXES | qa/common.md | qaBugRoutingService | bug task creation | bugs not routed |
| canvas:extract | ideasLabPromptBuilder | canvasExtractor | idea canvas items | ideas not captured |
| ps:extract | projectChatPromptBuilder | projectChatExtractor | canvas items → task CRUD | task changes not proposed |
| AC parsing | task description format | validationService | advisory validation | validation skipped |
| Structured schema | projectChatSchema.json | projectChatService | operations dispatch | parse error, no ops |
