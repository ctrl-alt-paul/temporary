# Project Lifecycle

## Overview

Every project moves through a defined lifecycle. The stage determines which departments are active, what gates apply, and what the CEO dashboard shows.

## Stages

```
  💡 Idea → 📋 Brief → 📐 Spec → 🎨 Design → 🔨 Build → 🧪 Test → 🚀 Launch → 🔧 Maintain → 📈 Grow
```

### 💡 Idea
- **Where**: Ideas Lab
- **Who**: CEO + Dex
- **Activity**: Free-form conversation, canvas filling, exploration
- **Exit**: CEO clicks "Generate Brief"
- **Gate**: Brief Approval (Gate 1)

### 📋 Brief
- **Where**: Project page (read-only brief)
- **Who**: CEO reviewing
- **Activity**: CEO reviews generated brief, approves or sends back
- **Exit**: CEO approves brief
- **Creates**: Project folder, project memory, backlog

### 📐 Spec
- **Where**: Project page
- **Who**: Product department
- **Activity**: Detailed requirements, user stories, feature matrix, acceptance criteria
- **Exit**: Spec deliverable submitted
- **Gate**: Spec Approval (Gate 2)

### 🎨 Design
- **Where**: Project page
- **Who**: Design department
- **Activity**: Wireframes, component specs, interaction flows
- **Exit**: Design deliverable submitted
- **Gate**: Design Approval (Gate 3)
- **Note**: May loop back to Spec if design reveals requirement gaps

### 🔨 Build
- **Where**: Project page + Git
- **Who**: Engineering department
- **Activity**: Implementation in milestones, PRs, tests
- **Exit**: Milestone PR submitted
- **Gate**: Implementation Review (Gate 4) per milestone
- **Note**: Large projects have multiple build cycles (milestone 1, 2, 3...)

### 🧪 Test
- **Where**: Project page
- **Who**: QA department
- **Activity**: Test plan execution, edge cases, regression, acceptance testing
- **Exit**: Test report submitted
- **Gate**: Release Approval (Gate 5)
- **Note**: Failures loop back to Build

### 🚀 Launch
- **Where**: Project page + Ops
- **Who**: Ops department + Marketing department
- **Activity**: Deployment, monitoring setup, landing page, launch comms
- **Gate**: External Communications (Gate 6) for any public content
- **Exit**: Product live, monitoring active

### 🔧 Maintain
- **Where**: Project page
- **Who**: Ops (monitoring), Engineering (bug fixes), QA (regression)
- **Activity**: Bug fixes, dependency updates, performance monitoring
- **Trigger**: Automated monitoring, user reports, scheduled maintenance
- **Gate**: Release Approval (Gate 5) for any changes shipped
- **Note**: This is the default steady state. Most projects spend most of their time here.

### 📈 Grow
- **Where**: Project page + Ideas Lab
- **Who**: CEO + Dex (strategy), then full pipeline for new features
- **Activity**: Feature planning, user feedback analysis, growth experiments
- **Trigger**: CEO decision to invest in growth
- **Note**: New features go through the full pipeline (Spec → Design → Build → Test → Launch) as sub-projects

## Stage Transitions

```
Idea ──[brief generated]──→ Brief
Brief ──[CEO approves]──→ Spec
Spec ──[spec delivered + CEO approves]──→ Design
Design ──[designs delivered + CEO approves]──→ Build
Build ──[milestone PR + CEO approves]──→ Test
Test ──[QA passes + CEO approves release]──→ Launch
Launch ──[deployed + live]──→ Maintain
Maintain ──[CEO decides to grow]──→ Grow
Grow ──[new feature scoped]──→ Spec (sub-project)
```

### Backward Transitions (Rejection Loops)
- Any gate rejection sends work back one stage
- Rejection reason is logged
- Re-entry through the same gate required

## Project Statuses

Within each stage, a project can be:

| Status | Meaning |
|---|---|
| **Active** | Work in progress |
| **Awaiting Approval** | At a gate, waiting for CEO |
| **Blocked** | Waiting on external dependency or escalation |
| **Paused** | CEO chose to pause (priority shift) |
| **Archived** | Abandoned or completed |

## Multi-Stage Projects

Large projects are broken into **milestones**. Each milestone flows through Build → Test independently:

```
Spec → Design → [Milestone 1: Build → Test] → [Milestone 2: Build → Test] → Launch
```

This allows incremental progress and earlier feedback loops.

## Dashboard Visibility

The CEO dashboard shows all projects as cards with:
- Project name + emoji
- Current stage (colour-coded)
- Current status
- Time in stage
- Next action required (if any — e.g., "Awaiting your approval")
- Token spend (actual vs. budget)

_Created: 2026-03-22_
