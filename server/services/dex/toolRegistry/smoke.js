/**
 * @module dex/toolRegistry/smoke
 * End-to-end smoke harness tool — slice 6.5.
 *
 * Fire-and-forget: dispatch kicks off the run asynchronously and returns a
 * run handle immediately. The harness itself runs in the background, posts
 * progress + summary via audit_log + chat, and writes a report to disk.
 *
 * Danger-zone because it:
 *   - Creates a real project (costs real money through tasks + specialists)
 *   - Hits real LLMs (up to $10/run per the cost cap)
 *   - Can't easily be "cancelled" mid-flight
 *
 * Spec: docs/dex/phase-e/slice-06.5-e2e-harness.md §5e.
 */
import * as e2eSmokeService from '../e2eSmokeService.js'

export const SMOKE_TOOLS = [
  {
    name: 'run_e2e_smoke',
    capability_group: 'diagnostics',
    danger_zone: true,
    requires_approval_in: ['supervised', 'autonomous', 'continuous'],
    severity: 'warn',
    description: 'Run the end-to-end smoke harness: seeds a weather-widget dummy project, drives the full pipeline through to maintain + review using real LLM calls, writes a report to the smoke project\'s docs/smoke-reports/. Fire-and-forget; returns a run handle immediately.',
    validateInput: () => ({ ok: true, errors: [] }),
    captureBefore: () => null,
    dispatch: async () => e2eSmokeService.runSmokeTest(),
    captureAfter: (output) => output
      ? { run_id: output.runId, project_id: output.projectId, ok: output.ok }
      : null,
    compensating_action: () => ({ type: 'none', reason: 'smoke_run_completes_asynchronously' }),
  },
]
