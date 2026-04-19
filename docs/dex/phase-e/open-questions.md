# Phase E — Open questions

Questions flagged by a slice that need CEO decision before the associated
work can start. Keep this file lean — entries come in, entries come out.

---

## 1. Specialist prompt layering — **RESOLVED 2026-04-19**

**Surfaced by:** slice 2 (UI + visibility)
**Raised:** 2026-04-18
**Resolved:** 2026-04-19 (CEO decision during slice 5 scoping)
**Status:** closed — implementation landed in slice 5

**Resolution (CEO, 2026-04-19):** persona **composes** with the task-type
prompt. Persona is role-wide identity and loads on every task the
specialist runs. Task-type prompts are role-play for a specific kind of
work (review, feature, scaffolding, etc.) and layer on top. **Task-type
wins on disagreement** — most-specific rule, same shape as the authority
cascade. Per-task context (project path, tasks, deliverables) is auto-
injected by code, not editable.

**Scope:** applies to all 6 specialists identically (Stitch, Rift, Nova,
Stride, Knox, Echo). Dex keeps its existing single persona editor, now
surfaced in the same "Personas & Prompts" tab as the specialists.

**Implementation:** slice 5 (combined with what would have been slice
5.5 — prompt editor UI). Personas stored as `persona/{agent}` rows in
`os_definitions`; task-type prompts stored as
`task-prompt/{agent}/{task_type}` rows. Loader helper is a single shared
`loadPrompt(key, fallback)` util in `server/services/promptLoader.js`.

**Owner (original):** CEO (Paul)
