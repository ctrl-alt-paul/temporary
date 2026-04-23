# 03 — Scope topology

Every conversation in Dex HQ has a **scope**. Scope determines: which tools are available, what context auto-loads, what memory persists, what canvas schema renders.

## First-class scopes (Tier 1)

Four scopes are CEO-navigable via the left rail in Dex HQ.

### scope=global

**When you're here.** Default on opening Dex HQ. Cross-project conversation, PS-level operations, things that don't belong to any one project.

**Auto-loaded context (orientation only):**
- Dex's persona + core memory
- List of active projects with stage + autonomy mode
- List of active ideas
- CEO Inbox summary count (pending items)
- Recent high-severity events (last 24h)

**Tools available:**
- All meta tools (`audit_ps`, `run_discover_scan` global modes, cross-project queries)
- All project tools (with explicit project_id argument)
- All idea tools
- All proposal tools (with explicit proposal_id)
- Global settings mutations (with authority check)

**Canvas schema.** Free-form notepad. Sections added ad-hoc by Dex or CEO.

**Memory.** Global — everything here persists across sessions and is accessible from any scope.

### scope=project

**When you're here.** Talking about a specific project. Most common scope for operational work.

**Auto-loaded context:**
- Project identity (name, stage, autonomy, meta flag)
- Brief one-line summary
- Current active work (running tasks + pending decisions)
- Last 5 audit events

**Tools available (scope-bound, project_id implicit):**
- Project CRUD (`update_project`, `set_autonomy_mode`)
- Plan tools (`propose_plan`, `decide_plan`, `cancel_plan`)
- Task tools (`create_reactive_task`, `modify_task`, `retry_failed_task`, `skip_failed_task`)
- Deliverable tools (`review_deliverable`, `get_deliverable_content`)
- Proposal tools (scoped to this project)
- Per-project Discovery (`run_feature_scan`)
- Change-request tools (`analyse_change_impact`, `propose_project_change`)
- Failed-task tools (`investigate_failure`, `propose_fix`, `apply_fix_and_retry`)
- Read tools (`read_project_file`, `search_codebase`, `get_task_status`, `get_decision_stream`)

**Tools NOT available:**
- Other projects' mutations
- Global settings changes
- Idea graduation tools (must be in scope=idea)
- Proposal approval for other projects

**Canvas schema.**
- **Summary** — rolling one-paragraph project summary, updated as conversation progresses.
- **Decisions** — locked decisions made in this conversation (pinnable to project memory).
- **Open questions** — outstanding items to resolve before proceeding.
- **Change log** — if this conversation is driving a change-request, the draft shape of the change.

**Memory.** Project-scoped memory file + access to global memory.

### scope=idea

**When you're here.** Fleshing out a new idea before it graduates to a project. Absorbs the Ideas Lab.

**Auto-loaded context:**
- Idea identity + current status (brainstorming / drafting / validated / graduated)
- Linked proposals (if Discover produced it)
- Linked canvas content

**Tools available:**
- Idea CRUD (`update_idea`, `delete_idea`)
- Brief builder (`extract_brief_from_conversation`, `refine_brief`)
- Market validation (`validate_idea`) — if Validate slice is live
- Graduation (`graduate_to_project`) — converts idea → project, preserving canvas + brief

**Tools NOT available:**
- Project tools (the idea isn't a project yet)
- Plan / task / deliverable tools

**Canvas schema.** Ideas Lab schema:
- **Problem** — what pain / need
- **Target user** — who feels it
- **Current alternatives** — what they use today
- **Solution sketch** — rough shape
- **Success metric** — how we'd know it worked
- **Brief draft** — assembled handoff to project stage

**Memory.** Idea-scoped memory. On graduation, selected parts transfer to project memory.

### scope=proposal

**When you're here.** Reviewing or discussing a specific proposal. Triggered from CEO Inbox click or from proposal list on Project Detail page.

**Auto-loaded context:**
- Proposal identity + kind (new_idea / feature / ps_improvement / change_request / fix)
- Current status (pending / approved / shelved / rejected)
- Source (which Discover scan / which review / which agent / which CEO request)
- Linked project or idea

**Tools available:**
- Proposal operations (`approve_proposal`, `shelve_proposal`, `reject_proposal`)
- Validate (`validate_proposal` — runs the Validate flow if not done)
- Evidence (`attach_evidence`, `request_more_research`)
- Refine (`refine_proposal` — updates specific sections via conversation)
- Convert (`convert_to_reactive_task`, `convert_to_idea_session`) — for approved proposals

**Tools NOT available:**
- Mutations on parent project (must switch to scope=project)
- Creating other proposals (must be global or project scope)

**Canvas schema.** L11 proposal template (required sections):
- What (concrete description)
- Why (problem, value, urgency)
- Research (codebase references, precedents, competitor / prior-art)
- Implementation approach (files, stages, agents, rough shape)
- Alternatives considered
- Risks + blast radius
- Dependencies
- Effort estimate
- Success criteria

Canvas shows the full template; Dex fills sections via tools or conversation. CEO can request more depth per section.

**Memory.** Proposal-scoped memory.

## NOT first-class scopes (Tier 2 — surface-lifted)

These are NOT navigable from the scope switcher. They appear as **entities within their parent scope**.

- **Review** — appears as a thread/card within scope=project canvas. Click to expand; doesn't change scope.
- **Deliverable** — expands inline in scope=project (modal or canvas insertion). If CEO wants a long conversation about a deliverable, Dex treats it as ongoing scope=project chat.
- **Task** — inline in scope=project. For failed-task investigation, scope=project with the task loaded as active context (not a new scope).
- **Specialist** — never a CEO-facing scope. Specialists are agents Dex dispatches internally. CEO sees specialist activity in the Decision Stream. If CEO wants to "talk to Knox directly," it's actually a scope=project conversation where Dex fans out to Knox.

**Why these stay Tier 2.** Each additional first-class scope adds cognitive load. Four scopes is the comfortable limit for a CEO to mentally navigate. Tier 2 entities don't need their own conversation threads — they live within the parent scope's conversation.

## Composition rules

**Rule 1 — Scopes nest, conversations don't auto-inherit.**

A proposal targeting project X lives inside X. scope=proposal loads the proposal's context but does NOT carry scope=project's conversation history. Clean thread. Dex has READ access to parent context via tools.

**Rule 2 — Scope switch = new thread + new canvas + new memory.**

Switching from scope=project-A to scope=project-B is not a filter; it's a context change. Threads are preserved per-scope so you can flip back.

**Rule 3 — Tool availability is scope-aware.**

- Each tool declares its allowed scopes in toolbelt metadata.
- Tools with implicit scope args (project_id) become explicit-args when called from parent scope.
- Attempting to call a tool from the wrong scope returns a structured error that Dex can present as "I can't do that here — switch to scope=X first."

**Rule 4 — Cross-scope primitives.**

These are accessible regardless of current scope:

- **Canvas** — every scope has canvas; content is scope-specific but the primitive is shared.
- **CEO Inbox** — always in the top-right corner; click opens the inbox overlay.
- **Decision Stream** — available globally (all projects) or filtered via scope=project.
- **Memory** — each scope has its own; global memory is readable from anywhere.

## Memory model

Four memory layers:

| Layer | Persists across | Example content |
|---|---|---|
| **Global** | Every session, every scope | Dex's persona, CEO preferences, cross-project patterns |
| **Project** | Sessions within scope=project-X | Gloworm's architectural decisions, local conventions |
| **Idea** | Sessions within scope=idea-Y | Problem framing, user research notes, brief drafts |
| **Proposal** | Sessions within scope=proposal-Z | Research context, alternatives evaluated |

Graduation paths:
- Idea → Project: selected parts of idea memory transfer into project memory on graduation.
- Proposal → Change-request: proposal memory becomes the audit trail for the executed change.

Garbage collection:
- Proposal memory cleaned up N days after shelve/reject (configurable).
- Idea memory retained; idea sessions may be resumed.
- Project memory retained indefinitely until project is archived + purged.

## Scope transitions

How CEO moves between scopes:

- **Global → Project** — click project in left rail OR say "switch to project X" (Dex handles).
- **Project → Proposal** — click a pending proposal in the project's Proposals tab OR the Inbox row.
- **Project → Idea** — rare; click a linked idea from project context.
- **Proposal → Project** — close the proposal (Approve/Reject/Shelve) OR click back in breadcrumb.
- **Idea → Project** — graduation event (not a nav action — a tool call that creates a project and migrates context).

**Scope shown in breadcrumb** at the top of the conversation. Always click-able to return to parent scope.

## Why this topology, not another

Alternatives considered and rejected:

- **Scope-as-filter (not a new thread).** Simpler to implement but means project context bleeds between unrelated projects. Bad UX.
- **More scopes (review/task/deliverable as first-class).** Explored. Would fragment CEO mental model past 4 surfaces comfortable limit. Net worse than surface-lifting.
- **No scoping (one giant conversation).** Impossible to reason about for a multi-project CEO. Dex would drift on every turn.
- **Project-only (no global / idea / proposal scopes).** Forces global-ops and cross-cutting concerns into arbitrary project scopes. Messy.

Four scopes with surface-lifted Tier 2 is the deliberate compromise between expressiveness and cognitive load.
