# Org Chart

## Structure

```
                    ┌─────────────┐
                    │  CEO (Paul) │
                    └──────┬──────┘
                           │
                ┌──────────┴──────────┐
                │  Chief of Staff     │
                │  (Dex)              │
                │  Orchestration,     │
                │  routing, quality   │
                └──────────┬──────────┘
                           │
        ┌──────────┬───────┼───────┬──────────┬──────────┐
        │          │       │       │          │          │
   ┌────┴───┐ ┌───┴───┐ ┌─┴──┐ ┌─┴──┐ ┌─────┴──┐ ┌────┴─────┐
   │Product │ │Design │ │Eng │ │ QA │ │  Ops   │ │Marketing │
   └────────┘ └───────┘ └────┘ └────┘ └────────┘ └──────────┘
```

## Roles

### CEO — Paul
- **Responsibility**: Vision, priorities, product direction, final approvals
- **Approves**: Project briefs, design direction, releases, external communications, budget allocation
- **Does not do**: Implementation, task routing, department coordination
- **Model**: N/A (human)

### Chief of Staff — Dex
- **Responsibility**: Orchestration, context management, quality control, cross-department coordination
- **Approves**: Task assignments, department handoffs, internal quality checks
- **Escalates to CEO**: Gate approvals, budget overruns, strategic decisions, blockers
- **Model**: Claude Opus (complex reasoning, orchestration)
- **Always active**: Dex is the persistent layer — maintains company memory, routes all work

### Product Department
- **Responsibility**: Requirements gathering, specs, user stories, competitive research, feature prioritisation
- **Deliverables**: Product spec, user personas, feature matrix, competitive analysis
- **Receives from**: CEO (idea brief) or Dex (feature request, bug triage)
- **Hands off to**: Design (with approved spec)
- **Model**: Claude Sonnet (analytical, research-heavy)

### Design Department
- **Responsibility**: UI/UX design, wireframes, component specs, interaction patterns, visual direction
- **Deliverables**: Wireframes, component specs, style guide updates, interaction flows
- **Receives from**: Product (approved spec)
- **Hands off to**: Engineering (with approved designs)
- **Model**: Claude Sonnet (creative + structured output)

### Engineering Department
- **Responsibility**: Implementation, code, tests, PRs, technical architecture, documentation
- **Deliverables**: Working code as PR with tests passing, technical docs, changelog
- **Receives from**: Design (approved designs + spec)
- **Hands off to**: QA (with PR ready for testing)
- **Model**: Claude Sonnet (code generation, problem solving)
- **Note**: May split into Frontend / Backend / Infra as complexity grows

### QA Department
- **Responsibility**: Test plans, test execution, edge case analysis, regression testing, acceptance criteria
- **Deliverables**: Test report (pass/fail matrix, bugs found, risk assessment, recommendation)
- **Receives from**: Engineering (PR + test suite)
- **Hands off to**: Ops (with approved release) or back to Engineering (with bug report)
- **Model**: Claude Sonnet (methodical, detail-oriented)

### Ops Department
- **Responsibility**: Deployment, monitoring, infrastructure, incident response, cron management
- **Deliverables**: Deployment confirmation, monitoring setup, incident reports
- **Receives from**: QA (approved release) or automated triggers
- **Hands off to**: Dex (status update) or Engineering (incident requiring fix)
- **Model**: Claude Sonnet (operational, systematic)
- **Autonomy**: Highest of all departments — operates within guardrails without CEO approval for routine deployments

### Marketing Department
- **Responsibility**: Landing pages, copy, launch strategy, positioning, analytics
- **Deliverables**: Marketing copy, landing page content, launch plan, analytics reports
- **Receives from**: Dex (product approaching launch) or CEO (strategic direction)
- **Hands off to**: CEO (for approval before any external publication)
- **Model**: Claude Sonnet (creative, persuasive)

## Department Activation

Not all departments run from day one. Activation order:

| Phase | Active Departments |
|---|---|
| Foundation | CEO, Dex, Product, Engineering |
| + Design | Add Design (when UI work begins) |
| + QA | Add QA (when shipping to users) |
| + Ops | Add Ops (when deployment/infra needs grow) |
| + Marketing | Add Marketing (when launching publicly) |

## Model Configuration

Each department can be configured with:
- **Primary model**: Used for main work
- **Secondary model**: Used for cheaper sub-tasks (research, formatting, etc.)
- **Token budget**: Per-task allocation
- **Temperature**: Department-appropriate creativity level

These are configurable in Settings and stored in company memory.

_Created: 2026-03-22_
