# Memory Architecture

## Problem
Multiple projects, multiple departments, one system. Without isolation, project A's context bleeds into project B's work. Without layering, every agent loads everything and burns tokens for no reason.

## Memory Layers

```
┌─────────────────────────────────────────┐
│  Layer 1: Global Memory (read by all)   │  ← Paul's prefs, working style, rules
├─────────────────────────────────────────┤
│  Layer 2: Company Memory (read by all)  │  ← Org chart, playbooks, standards, processes
├──────────┬──────────┬───────────────────┤
│ Layer 3a │ Layer 3b │ Layer 3c ...      │  ← Project Memory (isolated per project)
│ Project  │ Project  │ Project           │
│ Alpha    │ Beta     │ Gamma             │
├──────────┴──────────┴───────────────────┤
│  Layer 4: Session Memory (ephemeral)    │  ← Current conversation, discarded after distill
└─────────────────────────────────────────┘
```

### Layer 1: Global Memory
- **Contains**: Paul's preferences, communication style, general rules, non-project decisions
- **Files**: `MEMORY.md`, `USER.md`, `SOUL.md`, `IDENTITY.md`
- **Access**: Read by all agents, written only by Dex
- **Lifecycle**: Permanent, curated weekly

### Layer 2: Company Memory
- **Contains**: Org chart, department playbooks, process definitions, cross-project standards, design system tokens
- **Files**: `project-studio/` docs, playbooks, design system
- **Access**: Read by all departments, written by Dex on CEO approval
- **Lifecycle**: Evolves as company processes mature

### Layer 3: Project Memory (Isolated)
- **Contains**: Brief, spec, design docs, task log, department activity logs, decisions, feature log, test reports
- **Files**: `projects/<project-name>/` — each project gets its own directory
- **Access**: Only the department currently working on this project + Dex
- **Isolation**: Department agents receive ONLY their project's Layer 3 context, never other projects
- **Lifecycle**: Active during project, archived when project completes or is shelved

#### Project Memory Structure
```
projects/<name>/
├── brief.md              # Locked after approval
├── spec.md               # Product department output
├── design/               # Design department output
│   ├── wireframes/
│   └── components.md
├── decisions.md          # All project decisions, chronological
├── tasks/                # Task breakdowns and status
├── logs/                 # Department activity logs
│   ├── product.md
│   ├── design.md
│   ├── engineering.md
│   ├── qa.md
│   └── ops.md
├── test-reports/         # QA output
├── releases/             # Release notes
└── memory.md             # Project-specific context (learnings, gotchas, preferences)
```

### Layer 4: Session Memory
- **Contains**: Current conversation context, in-progress reasoning
- **Access**: Only the active agent
- **Lifecycle**: Ephemeral — distilled into Layer 1 or Layer 3 at session end, then discarded
- **Purpose**: Cheap working memory for the current task

## Context Loading Rules

When a department agent activates, it receives:

| Layer | Loaded | Notes |
|---|---|---|
| Layer 1 (Global) | ✅ Always | Compact — MEMORY.md only (~100 lines) |
| Layer 2 (Company) | ✅ Selective | Only its own playbook + relevant standards |
| Layer 3 (Project) | ✅ Its project only | Brief + spec + its department's log + decisions |
| Layer 3 (Other projects) | ❌ Never | Hard isolation |
| Layer 4 (Session) | ✅ Current session | Ephemeral context |

### Token Budget Per Context Load
- Layer 1: ~500 tokens (fixed, compact)
- Layer 2: ~1,000 tokens (playbook + relevant standards)
- Layer 3: ~2,000-5,000 tokens (varies by project maturity)
- Layer 4: conversation-dependent
- **Target**: Context load < 8,000 tokens before task-specific content

## Memory Operations

### Write Rules
| Who | Can Write To |
|---|---|
| Dex | All layers |
| Department agents | Layer 3 (their project only) + Layer 4 |
| CEO (via UI) | Layer 1, Layer 3 (any project) |

### Distillation
- Daily: Session memory (L4) → relevant project memory (L3) or global memory (L1)
- Weekly: Project memory (L3) pruned — move completed task details to archive, keep active context lean
- Monthly: Global memory (L1) reviewed — remove stale entries

### Search
- QMD indexes all layers
- Search scoped by project when in project context
- Cross-project search available to Dex and CEO only

## Department Logging

Every department logs its activity:

```markdown
# Engineering Log — Project Alpha

## 2026-03-22
### Task: Implement user auth
- Started: 14:00
- Model: claude-sonnet-4-6
- Token usage: ~12,000
- Outcome: PR #3 created, 14 tests passing
- Decisions: Chose JWT over session cookies (brief specified stateless API)
- Blockers: None
- Handed off to: QA
```

Logs serve dual purpose:
1. **Audit trail** — what did this department do and why
2. **Context for re-entry** — if the same department picks up the project later, it reads its own log to resume

_Created: 2026-03-22_
