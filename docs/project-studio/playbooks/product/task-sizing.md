# Product — Task Sizing Rules

## Combine Related Work
- Combine related functionality into single tasks. A task should represent a meaningful vertical slice, not a single function or UI element.
- If two tasks would modify the same files, combine them into one task.
- Power-ups, visual polish, and touch controls in a simple game = ONE task, not three.

## Maximum Task Counts by Project Type
- **Static projects** (single HTML/CSS/JS app): maximum **3 build tasks** (scaffolding, core features, integration)
- **Service projects** (single server): maximum **5-6 build tasks**
- **Multi-service projects** (backend + frontend): maximum **6-8 build tasks**

## Task Sizing
- Each task should take the engineering agent 3-10 minutes, not 30 seconds or 30 minutes
- If a task description is only 1-2 sentences, it's too small — combine with related work
- If a task description exceeds 500 words, it might be too large — consider splitting

## Design Stage
- For visually simple projects (games, CLI tools, single-page apps): **1 design task**
- Skip design entirely for projects with no visual UI (APIs, services, scripts)
- Include skip reason in `skipped_stages`

## Test Stage
- Usually **1 QA task** (full pass) unless the project has distinct test domains
- Skip only for trivially simple projects (single function, no UI)

## Launch Stage
- Usually **1 deploy task**
