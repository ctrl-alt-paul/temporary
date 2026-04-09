# Task: Build validation executor foundation

## Stage
build

## Priority
high

## Depends on
- Phase 2 (definition lifecycle, bindings, binding resolver)
- Phase 3 Task 01 (attempts/artifacts layer)
- Phase 3 Task 02 (normalisers — canonical evidence must exist to validate against)
- Phase 3 Task 03 (validation result layer — must be able to emit results)

## Goal
Create the foundation of a definition-driven validation executor that can read canonical evidence, resolve the applicable validation definition, and emit structured validation results.

## Background
Current validation is scattered across `validationService.js`, `taskRunnerService.js`, `qaBugRoutingService.js`, `gateService.js`, and `marketValidationService.js`. The executor will eventually replace these with definition-driven checks but this task only builds the foundation — it does not replace legacy paths.

## Build
- create `osValidationExecutor` service that:
  1. accepts an attempt_id (or attempt record)
  2. resolves the applicable validation definition via `osBindingResolver` (from Phase 2)
  3. reads the definition's checks, severity, and thresholds
  4. executes checks against the attempt's canonical evidence artifacts
  5. emits structured `os_validation_results` using the result layer (Task 03)
  6. classifies deviations: execution_issue, playbook_gap, validation_gap, prompt_gap, infra_issue
- implement a pilot run using the task completion validation definition as the first test case:
  - resolve the seeded task completion validation definition
  - run mapped checks (files_changed, tests_written, tests_pass, app_runs, etc.)
  - compare against canonical evidence from an OpenClaw or CLI attempt
- keep adapter boundaries clear for later cutover work (legacy services should remain untouched)

## Constraints
- do not replace any legacy validation paths yet — this runs alongside, not instead of
- do not wire into runtime code paths — this is callable but not auto-triggered
- keep the executor stateless: input is attempt + definition, output is result

## Files/areas likely affected
- `server/services/osValidationExecutor.*`
- may need thin adapters to map current check logic to definition-driven checks

## Acceptance criteria
- executor can process the task completion validation definition against a seeded/normalised attempt
- output shape matches `os_validation_results` schema exactly
- drift classification is populated correctly for test scenarios
- executor handles missing evidence gracefully (status: not_evaluable, missing_evidence_json populated)
- no legacy validation paths are modified

## Validation required
- executor unit tests with seeded definitions and evidence
- adapter tests mapping current check logic to definition checks
- classification tests (at least one scenario per classification type)
- missing evidence handling tests
- run `npm test` and report results
