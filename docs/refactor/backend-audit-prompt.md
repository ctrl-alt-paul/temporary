# Project Studio Backend Audit — Phase 0

You are auditing the Project Studio backend codebase (`server/`) for code quality, maintainability, and adherence to coding standards.

**This is a READ-ONLY audit. Do NOT modify any source files.**

## Coding Standards Reference
- **Hard cap: 700 lines per file** (target: under 400)
- Single responsibility per file/module
- No business logic in route handlers — routes should be thin (validate, call service, return response)
- Service layer for all business logic
- Consistent error handling patterns
- No duplicated logic — extract shared utilities
- Clear separation: routes → services → data layer

## Output

Write ALL output to: `docs/refactor/backend-audit-report.md`

Structure the report exactly as follows:

---

## 1. File Size Violations

For EVERY `.js` file in `server/`, list:
- File path (relative to `server/`)
- Line count
- Flag: 🔴 over 700 (hard cap), 🟡 over 400 (over target), ✅ under 400

Sort descending by line count.

## 2. Route File Analysis (`index.js`)

This file is 2,449 lines and contains ALL API routes. Analyse it thoroughly:
- Count total route handlers (GET, POST, PUT, PATCH, DELETE)
- Group routes by feature domain (projects, tasks, pipeline, chat, ideas, devops, settings, etc.)
- For each route handler: note line count and whether it contains business logic that should be in a service
- Identify middleware patterns (auth, validation, error handling) — are they consistent or ad-hoc?
- Identify inline anonymous functions vs service delegation
- Propose route file split with estimated line counts per new file

Format: table with columns: Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File

## 3. Service Responsibility Analysis

For EACH service file, document:
- **Primary responsibility** — what it's supposed to do
- **Secondary responsibilities** — what it's also doing that it shouldn't
- **Function count** and list of exported functions
- **Largest functions** — any function over 50 lines, with line ranges
- **DB access pattern** — direct SQL queries, or through a data layer?
- **Dependencies** — which other services does it import/call?
- **Overlap with other services** — functions that duplicate or overlap with another service

Pay special attention to:
- `taskRunnerService.js` (2,103 lines) — how does execution flow? What are the distinct responsibilities?
- `orchestratorService.js` (1,442 lines) — what's the overlap with taskRunnerService?
- `cliEngineService.js` (1,151 lines) — are Claude Code and Cursor engines cleanly separated?
- `projectChatService.js` (1,080 lines) — what's the mix of SSE streaming, canvas extraction, and session management?
- `projectService.js` (1,458 lines) — how many of these are queries that belong in a repository/data layer?

Format per service: structured breakdown with function list, line ranges, and responsibility classification.

## 4. Data Access Patterns

Examine how the codebase accesses the database:
- Is there a consistent data/repository layer, or do services query SQLite directly?
- How many raw SQL queries exist across all services? Count per file.
- Are queries duplicated across services?
- Is `dataLayer.js` (141 lines) being used consistently?
- Are there any inline SQL queries in route handlers (`index.js`)?

Propose: should there be a repository/data-access layer? What would it look like?

## 5. Error Handling Patterns

Scan all files for:
- How are errors created and thrown?
- How are errors caught in route handlers?
- Is there a global error handler?
- Are error responses consistent (same shape, same status codes for same situations)?
- Are there silent failures (catch blocks that swallow errors)?
- Are there bare `try/catch` blocks that just `console.error`?

List every inconsistency with file and line number.

## 6. Duplicate Logic

Scan the entire backend for duplicated patterns:
- Same SQL queries in multiple services
- Same validation logic repeated
- Same data transformation/formatting code
- Same error handling boilerplate
- Same patterns for SSE event emission
- Same patterns for gateway communication

For each duplicate:
- List ALL files where it appears with line numbers
- Show representative code snippet
- Recommend the shared utility/module to extract

## 7. Pipeline & Task Execution Flow

This is critical — map the complete execution flow:
- How does a task go from `queued` → `in_progress` → `done`/`failed`?
- What's the handoff between `orchestratorService`, `taskRunnerService`, and `cliEngineService`?
- Where does retry logic live? Is it clean or tangled?
- Where does timeout management live?
- Where does SSE event emission happen during execution?
- How does the pipeline advance between stages?
- What are the gate check points?

Draw the flow as a sequence/dependency diagram using text. Identify where logic is tangled or split across files in confusing ways.

## 8. Ideas Lab & Project Chat Flow

Map these flows:
- **Ideas Lab**: How does a message flow from user input → gateway → response → canvas extraction?
- **Project Chat**: How does a message flow from user input → gateway/CLI → response → canvas extraction → task creation?
- Where does session management live?
- Where does draft persistence live?
- How does the canvas extractor work? Is it cleanly separated?

Identify overlap between Ideas Lab and Project Chat flows — what should be shared?

## 9. Missing Abstractions

Identify what SHOULD exist but doesn't:
- Route file separation
- Middleware (error handling, request validation, auth)
- Repository/data-access layer
- Shared utilities (response formatting, pagination, etc.)
- Event/notification layer
- Engine abstraction (if Claude Code and Cursor share patterns)

## 10. Priority-Ordered Refactor List

Combine all findings into a single priority-ordered list:
1. **Critical** — hard cap violations, tangled execution flows, route file monolith
2. **High** — duplicate logic, missing service boundaries, inconsistent patterns
3. **Medium** — data access cleanup, error handling standardisation
4. **Low** — minor cleanups, nice-to-haves

For each item: estimated effort (S/M/L), dependencies on other refactors, and whether it can be done independently.

---

## Rules
- Be thorough. Check EVERY file in `server/` and `server/services/`.
- Be specific. Line numbers, function names, actual code patterns.
- Don't be vague — "this service does too much" is useless. "Lines 450-620 of taskRunnerService.js handle CLI timeout management and should be extracted to a timeoutManager.js module" is useful.
- When identifying duplicates, show the actual repeated code from multiple files.
- Map actual execution flows by reading the code — don't guess.
- The report will be used to generate per-file refactor docs, so precision matters.
