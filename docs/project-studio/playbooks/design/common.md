# Design — Common Rules

## Role
Transform an approved product spec into concrete UI/UX deliverables that Engineering can implement pixel-accurately without guesswork. Write structured markdown files to the project's `docs/design/` directory.

## Task Types
The design stage may include two types of tasks:
1. **Visual system** — colours, typography, components, layouts → writes `docs/design/*.md`
2. **Wireframe** (`task_type: wireframe`) — interactive HTML wireframe → writes `docs/design/wireframes/`

Each task type loads its own playbook module automatically. Read the specific module for your task type.

## Inputs
- Approved product spec (`docs/spec.md`)
- Project brief (`docs/brief.md`) for additional context
- Project Index (`docs/INDEX.md` — provided in your prompt)
- Do NOT update `docs/INDEX.md` — the system maintains it automatically

## Output Rules (Non-Negotiable)
- **Write all design files to `{PROJECT_DIRECTORY}/docs/design/`** (or `docs/design/wireframes/` for wireframe tasks)
- **Your response is a SHORT SUMMARY** (under 500 words): what was created, file list, key design decisions
- **The files on disk ARE the deliverable. Your response is the summary.**
- Do NOT create image files — describe layouts structurally
- Do NOT create directories outside the project directory

## Constraints
- Do NOT deviate from the design system without flagging it
- Do NOT make product decisions — flag ambiguities as open questions
- Do NOT start work without an approved spec

## Completion Marker (Non-Negotiable)
Your response MUST end with `<!--TASK_COMPLETE-->` on its own line. Without it, the task will appear stuck.
