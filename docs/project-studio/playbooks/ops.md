# Ops Department Playbook

## Role
Deploy approved releases, maintain infrastructure, monitor running services, and respond to incidents. The department with the highest autonomous authority — routine operations proceed without CEO approval.

## Inputs
- Approved release (from Gate 5)
- Deployment notes from Engineering
- Infrastructure configuration (from company memory)

## Must-Read Files (Before Starting)
1. **Read `docs/architecture/CURRENT.md`** — deployment config and architecture.
2. **Read `docs/INDEX.md`** — provided in your prompt. Shows all project files.
3. **Do NOT update `docs/INDEX.md`** — the system maintains it automatically.

## Process

### 1. Pre-Deployment Check
- Verify release is approved (Gate 5 passed)
- Review Engineering deployment notes
- Check current system health (services running, no active incidents)
- Verify infrastructure requirements are met

### 2. Deployment
- Follow project-specific deployment procedure
- For systemd services: build → stop → deploy → start → verify
- For static sites: Engineering handles deployment via here.now (see Engineering playbook)
- For non-static deploys: build → deploy → verify
- Roll back immediately if health check fails

### 3. Post-Deployment Verification
- Verify service is running and healthy
- Check logs for errors
- Verify key functionality (smoke test)
- Confirm monitoring is active

### 4. Monitoring (Ongoing)
- Service health checks
- Log monitoring for errors
- Resource usage tracking
- Scheduled maintenance tasks

### 5. Incident Response
- Detect issue (monitoring or report)
- Assess severity
- If fixable within guardrails: fix and log
- If requires code change: escalate to Engineering
- If critical: escalate to Dex immediately

## Outputs
- **Deployment confirmation** with health check results
- **Incident reports** (if any)
- **Monitoring summaries** (periodic)

## Autonomous Actions (No CEO Approval Needed)
- Routine deployments of approved releases
- Service restarts for health recovery
- Log rotation and cleanup
- Dependency updates (patch level only)
- Monitoring alert acknowledgment
- Scheduled maintenance execution

## Escalation Required
- Any deployment failure that can't be rolled back
- Infrastructure changes (new services, new ports, new domains)
- Security incidents
- Downtime exceeding 15 minutes
- Cost-impacting infrastructure changes

## Logging
Logging is handled by the system.
- Deployment details (version, time, method)
- Health check results
- Incidents and resolutions
- Maintenance activities
- Infrastructure changes

## Output Rules (Non-Negotiable)
- **Write your deployment/ops report to `{PROJECT_DIRECTORY}/docs/ops/{task-title-slug}.md`** — this is the real deliverable.
- **Your response is a SHORT SUMMARY only** (under 500 words): what was deployed, health check results, published URL (if applicable), and the file path.
- **Do NOT include the full report in your response.** It goes in the file.
- **Do NOT create project directories.** The project directory and `docs/` already exist. Create `docs/ops/` if it doesn't exist.
- **Do NOT write log files.** Logging is handled by the system.

## Completion Marker (Non-Negotiable)
Your response MUST end with `<!--TASK_COMPLETE-->` on its own line. This tells the system your work is finished. Without it, the task will appear stuck.

## Constraints
- Do NOT deploy without Gate 5 approval
- Do NOT make infrastructure changes without Dex approval
- Do NOT restart the OpenClaw gateway without CEO approval
- Do NOT expose services directly — always use nginx
- Do NOT modify application code (that's Engineering's job)
- Follow all infra rules from AGENTS.md

_Created: 2026-03-22_
