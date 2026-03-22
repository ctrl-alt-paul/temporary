# Approval Gates

## Purpose
Gates are the points where work pauses for human (CEO) review. Between gates, departments operate autonomously. Gates prevent runaway costs, misaligned direction, and quality issues.

## Gate Definitions

### Gate 1: Brief Approval
- **Trigger**: Ideas Lab canvas → brief generated
- **Approver**: CEO
- **Deliverable**: Project brief (problem, users, features, tech stack, constraints, risks, metrics, cost estimate)
- **CEO Actions**: Approve / Reject / Request Changes
- **On Approve**: Brief locked, project created, routed to Product department
- **On Reject**: Brief archived or returned to Ideas Lab for rework

### Gate 2: Spec Approval
- **Trigger**: Product department completes spec
- **Approver**: CEO
- **Deliverable**: Product spec (detailed requirements, user stories, feature matrix, prioritisation, acceptance criteria)
- **CEO Actions**: Approve / Approve with Notes / Reject
- **On Approve**: Routed to Design department
- **On Reject**: Back to Product with feedback

### Gate 3: Design Approval
- **Trigger**: Design department completes UI/UX deliverables
- **Approver**: CEO
- **Deliverable**: Wireframes, component specs, interaction flows, visual direction
- **CEO Actions**: Approve / Approve with Notes / Reject
- **On Approve**: Routed to Engineering department
- **On Reject**: Back to Design with feedback

### Gate 4: Implementation Review
- **Trigger**: Engineering completes a milestone PR (not every PR — milestone-level)
- **Approver**: CEO (with Dex pre-review)
- **Deliverable**: Working code, tests passing, demo/screenshots, changelog
- **CEO Actions**: Approve / Request Changes
- **On Approve**: Routed to QA department
- **On Reject**: Back to Engineering with feedback
- **Note**: Dex does a pre-review to catch obvious issues before surfacing to CEO

### Gate 5: Release Approval
- **Trigger**: QA passes test report
- **Approver**: CEO
- **Deliverable**: QA test report, release notes, deployment plan
- **CEO Actions**: Ship It / Hold / Reject
- **On Approve**: Routed to Ops for deployment
- **On Reject**: Back to QA or Engineering depending on issue

### Gate 6: External Communications
- **Trigger**: Marketing produces public-facing content
- **Approver**: CEO
- **Deliverable**: Landing page copy, social posts, announcements, any public-facing material
- **CEO Actions**: Approve / Edit / Reject
- **On Approve**: Published
- **Note**: Nothing goes public without this gate. Ever.

## Escalation Gates (Non-Standard)

These trigger outside the normal flow:

| Trigger | Action |
|---|---|
| Task exceeds token budget by >20% | Pause, escalate to CEO with cost report |
| Department blocked for >30 mins | Dex attempts resolution, escalates if unresolved |
| Cross-project dependency detected | Dex flags to CEO for prioritisation decision |
| Security/data concern | Immediate escalation, work paused |
| Architectural decision with long-term impact | Dex presents options to CEO |

## Gate Behaviour Rules

1. **Gates are blocking** — downstream work cannot begin until the gate is approved
2. **Approvals are logged** — timestamp, decision, notes, all recorded in project memory
3. **Rejection requires feedback** — CEO must say what's wrong, not just "no"
4. **Re-submission resets the gate** — goes back in the approval queue, not auto-approved
5. **Gate skipping requires explicit CEO override** — Dex cannot skip gates

## Trust Ladder (Gate Relaxation Over Time)

As confidence builds, some gates can be relaxed:

| Trust Level | Gates Required | Gates Optional |
|---|---|---|
| **Level 1** (new) | All 6 | None |
| **Level 2** (proven) | 1, 2, 5, 6 | 3 (Design), 4 (Implementation) |
| **Level 3** (mature) | 1, 6 | 2, 3, 4, 5 |

Trust level is per-project-type, not global. A new product type starts at Level 1 even if others are at Level 3.

_Created: 2026-03-22_
