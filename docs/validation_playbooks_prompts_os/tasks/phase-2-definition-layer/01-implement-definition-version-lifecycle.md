# Task: Implement definition/version lifecycle

## Stage
build

## Priority
critical

## Depends on
- Phase 1 complete (schema, repos, seeded data)

## Goal
Implement the managed lifecycle for OS definitions so playbooks, prompts, validations, and contracts can exist as draft, published, and archived entities without affecting runtime until explicitly published.

## Build
- implement `osDefinitionService` for definition CRUD (create, get, list, archive)
- implement `osVersionService` for version lifecycle:
  - create draft version (copies published content as starting point)
  - edit draft version (update content_body, metadata_json, change_summary)
  - publish draft (sets published_at, updates definition's current_version_id)
  - archive definition (preserves all versions and history)
- support all definition types: playbook, prompt, validation, parser_contract
- enforce immutability of published versions (no edits after published_at is set)
- enforce that only one draft version can exist per definition at a time

## Files/areas likely affected
- `server/services/osDefinitionService.*`
- `server/services/osVersionService.*`
- repos from Phase 1 (`osDefinitionRepo`, `osBindingRepo`)

## Acceptance criteria
- new definitions can be created with initial draft version
- draft versions can be created from published versions (content copy)
- draft versions can be edited freely
- publish transitions draft → published (sets published_at, immutable thereafter)
- attempt to edit a published version returns an error
- archive preserves all version history (nothing deleted)
- definition status reflects current state (draft if only drafts exist, published if a published version exists, archived if explicitly archived)

## Validation required
- lifecycle state machine tests (create → draft → publish → archive)
- immutability enforcement tests (reject edits to published versions)
- concurrent draft prevention tests
- run `npm test` and report results
