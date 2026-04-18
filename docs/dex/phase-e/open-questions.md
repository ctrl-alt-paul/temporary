# Phase E — Open questions

Questions flagged by a slice that need CEO decision before the associated
work can start. Keep this file lean — entries come in, entries come out.

---

## 1. Specialist prompt layering

**Surfaced by:** slice 2 (UI + visibility)
**Raised:** 2026-04-18
**Status:** open — no editor shipped until answered

**The question:**
Right now the only editable system prompt is Dex's persona (lives in the
OC agent config at `~/.openclaw/agents/main/`, editable via Dex HQ
Settings → Persona Prompt). Specialists (Knox/Nova/Stitch/Stride/Rift/Echo)
have no equivalent surface. CEO asked for one. Before we build an editor
we need to decide what a "specialist prompt" actually is:

- **Composes** with the per-task-type playbook (prepended / appended)?
- **Replaces** the playbook entirely for that specialist?
- **Sits above** as role-wide guidance, with the playbook layered on per
  task type?

Each has different authoring ergonomics and different drift risks with
the existing `os_definitions` playbooks. The tier resolver's
DEPARTMENT_ROLE_MAP + playbook slots assume one playbook per (department,
task_type) — adding a specialist dimension changes that shape.

**Why it matters:**
Engineering tasks route to Stride by DEPARTMENT_ROLE_MAP today. If CEO
writes a "Stride prompt" that only applies to certain task_types
(feature/integration but not scaffolding), the loader needs to know that
slice. Without a decision the editor is pure speculation.

**Needs:**
- CEO written decision on the three options.
- Scope: applies to all six specialists identically or only a subset?
- Precedence: what wins when the specialist prompt and the playbook
  disagree?

**Owner:** CEO (Paul)
