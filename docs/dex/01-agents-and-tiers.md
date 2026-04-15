# Dex Autonomy — Agents, Engines & Tiers

**Status:** Locked (2026-04-14)
**Scope:** Engine/model selection strategy for Dex and all sub-agents. The source of truth for Dex Settings defaults and per-project stage-setting fallback logic.

---

## 1. Economic rules (hard constraints)

1. **Never use OC + any Claude model** (Opus / Sonnet / Haiku). OC routes Claude traffic at API rates — forbidden.
2. **Prefer session-based engines** (flat-rate subscriptions already paid). Session cost = effectively free.
3. **Coding must use a CLI.** CLI agents have persistent filesystem context — they don't burn tokens investigating files. OC gateway cannot; it burns tokens on context acquisition.
4. **Non-coding / data-only tasks may use OC.** OC has superior native understanding of OC itself (scans, proposals, gateway internals).
5. **Per-call engines (Minimax M2.7 via OC)** are tiny cost but never primary until further testing proves quality.

## 2. Approved engine inventory

| Engine | Model | Cost shape | Filesystem | Notes |
|---|---|---|---|---|
| Claude Code CLI | Opus | Session | ✓ | Heavy reasoning, session-resumable |
| Claude Code CLI | Sonnet | Session | ✓ | Faster, cheaper inside same session plan |
| Codex CLI | (default) | Session | ✓ | Smart + cheap, session-resumable |
| Cursor CLI | **Composer 2** | Session (Cursor Pro) | ✓ | Composer 2 is subscription-covered. Avoid Claude/other via Cursor — API cost. |
| OC Gateway | Codex 5.4 | Session | ✗ | Smart, session-based, OC-native understanding |
| OC Gateway | Minimax M2.7 | Per-call (tiny) | ✗ | Very cheap; quality not yet proven |
| OC Gateway | Any Claude | API — **FORBIDDEN** | ✗ | Never use |

## 3. Tier ladders per agent

Tiers represent decision order. **T1 is the starting tier** for the task. Downgrade on budget pressure, upgrade on retry, escalate on T1 double-failure.

### Dex — orchestrator
| Tier | Engine | Model | Rationale |
|---|---|---|---|
| T1 | Claude Code CLI | Opus | Cross-project reasoning, proposal writing, recovery decisions. Session-flat, Opus judgment. |
| T2 | OC Gateway | Codex 5.4 | Routine status check-ins, cross-project summaries. No file access needed. |

*No T3 — Dex's work is never trivial enough for Minimax.*

### Rift — planning (spec, task-sizing, assessment)
| Tier | Engine | Model | Rationale |
|---|---|---|---|
| T1 | Claude Code CLI | Opus | Full project decompositions, assessments on existing codebases. |
| T2 | OC Gateway | Codex 5.4 | Task sizing from existing spec, smaller re-plans. |
| T3 | OC Gateway | Minimax M2.7 | Trivial plan edits, one-field updates. |

**Per-task max tier:**
- `spec`: T1 only
- `task-sizing`: T2 max
- `assessment`: T1 only

### Nova — design (visual-system, wireframe)
| Tier | Engine | Model | Rationale |
|---|---|---|---|
| T1 | Claude Code CLI | Sonnet | Design systems + wireframe HTML/CSS. Sonnet beats Opus for UI pattern speed. |
| T2 | Codex CLI | (default) | Wireframe iterations, smaller visual tweaks. |
| T3 | Cursor CLI | Composer 2 | Fallback when T1/T2 get stuck. |

*No OC tier — design is coding.*

### Knox — engineering (scaffolding, feature, integration)
| Tier | Engine | Model | Rationale |
|---|---|---|---|
| T1 | Claude Code CLI | Opus | Features, integrations — hard coding, Opus judgment matters. |
| T2 | Codex CLI | (default) | Mechanical scaffolding, simple feature bodies. |
| T3 | Cursor CLI | Composer 2 | Fallback on repeated Knox failure. |

**Per-task max tier:**
- `scaffolding`: T2 max (mechanical — don't burn Opus)
- `feature`: T1
- `integration`: T1

*No OC tier — engineering is coding.*

### Stitch — QA (test-report, testing-static, testing-service)
| Tier | Engine | Model | Rationale |
|---|---|---|---|
| T1 | Claude Code CLI | Sonnet | Reading test output, analysing bugs. Sonnet is plenty. |
| T2 | Codex CLI | (default) | Routine test-report tasks. |
| T3 | Cursor CLI | Composer 2 | Fallback. |

*No Opus (overkill), no OC (needs file access).*

### Stride — ops (deploy, launch, readme, launch-copy)
| Tier | Engine | Model | Rationale |
|---|---|---|---|
| T1 | Claude Code CLI | Sonnet | Deploy scripts, complex READMEs, configs — file access essential. |
| T2 | Codex CLI | (default) | Simple deploys, doc updates. |
| T3 | OC Gateway | Codex 5.4 | **Launch-copy only** — pure text, no files. |

**Per-task max tier:**
- `deploy`: T2 max
- `readme`: T2 max
- `launch-copy`: T3 OK (only task safe to escape to OC)

### Echo — discovery (scans, proposal generation)
**Inverted ladder** — OC beats CLI here because scans are data-driven and OC understands its own scan/proposal ecosystem better.

| Tier | Engine | Model | Rationale |
|---|---|---|---|
| T1 | OC Gateway | Codex 5.4 | Deep scans, proposal analysis. Native OC understanding. |
| T2 | OC Gateway | Minimax M2.7 | Quick triage scans, competitor-signal freshness checks. |
| T3 | Claude Code CLI | Sonnet | Fallback only if OC gateway down / rate-limited. |

## 4. Decision rules within a ladder

Each sub-agent follows the same bounded decision logic:

1. **Start tier** = `min(agent_default_tier, task_type_max_tier, project_stage_override_tier)` for this task.
2. **Budget gate check** (pre-flight): if credits forecast shows T1 cost breaches gate → drop one tier.
3. **On run failure** (no completion marker / timeout / validation fail):
   - First failure → bump up one tier and retry (if allowed by max-tier cap)
   - Second failure on T1 → escalate to Dex, file proposal, stop
4. **No free invention.** Sub-agents choose *from the configured ladder only*.

Dex may override a sub-agent's tier choice ("Knox, use T1 only on this one — critical").

## 5. Override precedence (most specific wins)

```
Task pin (rare, CEO-locked)
  ↓ overrides
Project stage setting (existing dialog — unchanged)
  ↓ overrides
Agent ladder + task-type max tier (new, Dex Settings)
  ↓ overrides
Shipped agent defaults
```

Existing per-stage engine/model override dialog stays exactly as-is. Agent ladders are a *new layer underneath* that kicks in when a stage has no explicit override.

## 6. Concurrency caps

Per-agent max parallel CLI sessions. Prevents saturating Claude/Codex/Cursor session windows.

**Default cap: 2 per agent. Adjustable per agent in Dex Settings.**

Enforcement: Dex's scheduler checks active CLI sessions before spawning. If cap hit → queue internally (not work_queue; Dex-local queue) until a slot frees.

## 7. Typical project walkthrough (validation of ladder design)

A full project build end-to-end, with engine per step:

| Phase | Agent | Engine | Notes |
|---|---|---|---|
| Brief arrives | Dex | Claude CLI / Opus | Session |
| Decompose project | Rift | Claude CLI / Opus | T1 — spec stage |
| Task sizings | Rift | OC / Codex 5.4 | T2 — bulk sizing |
| Scaffolding | Knox | Codex CLI | T2 max — mechanical |
| Features | Knox | Claude CLI / Opus | T1 — hard work |
| Visual system | Nova | Claude CLI / Sonnet | T1 — design code |
| Wireframes | Nova | Codex CLI | T2 — iterations |
| Testing | Stitch | Claude CLI / Sonnet | T1 |
| Deploy | Stride | Claude CLI / Sonnet | T1 — configs |
| Launch copy | Stride | OC / Codex 5.4 | T3 — text-only |
| Post-launch scan | Echo | OC / Codex 5.4 | T1 — OC-native |
| Improvement proposals | Dex | Claude CLI / Opus | T1 |

**Total API burn: zero.** All session-flat or Minimax pennies. The Credits forecast watches session-window limits (hourly/weekly caps), not dollars.

## 8. Configuration surface

### Global defaults
**Dex Settings page → Agents tab.** One panel per agent:
- Ladder editor (reorder tiers, change engine/model per tier)
- Per-task-type max-tier table
- Max parallel sessions (default 2)
- Enable/disable the agent entirely

### Per-project override
Existing **stage settings dialog** — unchanged. When set, supersedes agent ladder for that stage.

### Per-task pin
Rare. Available via task edit modal → "Pin engine/model" field. CEO-only.

## 9. Data shape (for schema draft)

```jsonc
// agent_config table (one row per sub-agent, global)
{
  "agent_key": "knox",
  "enabled": true,
  "max_parallel_sessions": 2,
  "tiers": [
    { "tier": 1, "engine": "claude-code-cli", "model": "opus" },
    { "tier": 2, "engine": "codex-cli", "model": null },
    { "tier": 3, "engine": "cursor-cli", "model": "composer-2" }
  ],
  "task_type_caps": {
    "scaffolding": 2,
    "feature": 1,
    "integration": 1
  }
}
```

## 10. Must-build

1. New table `agent_config` (migration 056) — one row per sub-agent. Schema matches §9 JSON shape: `agent_key`, `enabled`, `max_parallel_sessions`, `tiers_json`, `task_type_caps_json`, `updated_at`.
2. CRUD endpoints: `GET /api/dex/agents`, `PATCH /api/dex/agents/:key` — writes to `agent_config`.
3. Seed migration populates defaults per §3 tables (shipped ladders).
4. Dex Settings → Agents tab (UI editor) — per spec 02 §9.

## 11. Open items (not blocking lock-in)

- Minimax quality re-evaluation after first production use (revisit whether it can be a primary for any agent)
- Per-agent model-version pinning vs "latest stable" — deferred, not needed at launch

_Locked 2026-04-14. Changes require a new version of this doc + Dex Settings migration._
