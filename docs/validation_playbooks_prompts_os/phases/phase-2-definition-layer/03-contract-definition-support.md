# Phase 2.3 — Contract Definition Support

## Build

Represent parser/marker contracts as manageable definitions with metadata for:
- marker format
- regex/pattern
- expected payload schema
- parser owner service
- failure protocol
- side effects

## Files likely involved

- `server/services/osContractService.*`
- `server/repos/osContractRepo.*`
- schema helpers for contract metadata

## Constraints

- descriptive support first; do not swap parser runtime yet
- preserve exact current contract semantics from `../../07-parser-marker-contracts.md`

## Acceptance criteria

- all current contracts can be stored and inspected as definitions
- contract metadata is versioned
- side effects and failure protocol are visible in stored data

## Validation

- contract serialization tests
- contract completeness tests for current known set
