# Department Playbooks

Each department has a modular playbook assembled from task-specific modules. The orchestrator selects the right modules based on department, task type, and runtime type.

## Directory Structure

```
playbooks/
├── engineering/
│   ├── common.md          # Role, exec rules, file rules, report format, TASK_COMPLETE
│   ├── scaffolding.md     # Project setup, architecture doc, multi-file rules
│   ├── feature.md         # Vertical slice process, UI rules, documentation
│   ├── integration.md     # Final verification checklist
│   ├── launch.md          # Deploy process (static + service)
│   ├── testing-static.md  # Static project testing (preview URL, no servers)
│   └── testing-service.md # Service project testing (systemd, curl)
├── product/
│   ├── common.md          # Role, output rules, constraints, TASK_COMPLETE
│   ├── spec.md            # Full spec process, TASK_PLAN format, quality checklist
│   └── task-sizing.md     # Task consolidation rules, max counts by project type
├── design/
│   ├── common.md          # Role, output rules, constraints, TASK_COMPLETE
│   └── visual-system.md   # Design files to create, token system, component framework
├── qa/
│   ├── common.md          # Role, output rules, constraints, TASK_COMPLETE
│   └── test-report.md     # Test process, report template, severity ratings
├── ops/
│   ├── common.md          # Role, output rules, constraints, TASK_COMPLETE
│   └── deploy.md          # Deploy process (static + service), report template
└── marketing/
    ├── common.md          # Role, output rules, constraints, TASK_COMPLETE
    └── launch-copy.md     # Landing page, email, social, app store copy
```

## Assembly Logic

The `assemblePlaybook(department, taskType, runtimeType)` function in `orchestratorService.js` selects modules:

| Department | Modules assembled |
|---|---|
| Engineering (scaffolding, static) | common + scaffolding + testing-static |
| Engineering (feature, service) | common + feature + testing-service |
| Engineering (launch, static) | common + launch + testing-static |
| Product | common + spec + task-sizing |
| Design | common + visual-system |
| QA | common + test-report |
| Ops | common + deploy |
| Marketing | common + launch-copy |

## Key Design Decisions

- **common.md** always included — contains non-negotiable rules and TASK_COMPLETE marker
- Task-specific modules avoid repeating rules already in common
- Engineering gets runtime-specific testing module (static vs service)
- Non-engineering departments have one module each (simpler structure)
- Module files are cached in memory (no re-reads between tasks)
- Falls back to single-file `{department}.md` if directory doesn't exist (backwards compat)

## Editing

Edit individual module files directly. Changes take effect on next task execution (cache clears on service restart). All playbook content is in these files — the orchestrator does NOT add hardcoded rules on top.

_Updated: 2026-03-26_
