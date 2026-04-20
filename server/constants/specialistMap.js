/**
 * Shared specialist-roster constants. Canonical source — imported by the
 * tier resolver, the plan builder, the rationale service, and the task
 * meta endpoint. Prevents FE/BE + resolver/UI drift.
 *
 * Any new specialist goes here first; callers read the map.
 *
 * Spec: docs/dex/phase-e/01-authority-model.md §1.
 * @module server/constants/specialistMap
 */

/**
 * Department identifier (on tasks + work_queue) → specialist role key.
 * Tasks without a department fall back to 'stride' (engineering) — matches
 * existing draftPlanBuilder behaviour.
 */
export const DEPARTMENT_ROLE_MAP = {
  engineering: 'stride',
  design: 'nova',
  qa: 'rift',
  product: 'echo',
  ops: 'echo',
}

/** Human-readable specialist name for UI display. */
export const SPECIALIST_LABELS = {
  knox: 'Knox',
  nova: 'Nova',
  stitch: 'Stitch',
  stride: 'Stride',
  rift: 'Rift',
  echo: 'Echo',
}

/** Best-effort label lookup; capitalises unknown role keys. */
export function specialistLabel(roleKey) {
  if (!roleKey) return 'Unknown'
  return SPECIALIST_LABELS[roleKey] || (roleKey.charAt(0).toUpperCase() + roleKey.slice(1))
}

/** Resolve the specialist role for a given department id (nullable). */
export function roleForDepartment(departmentId) {
  if (!departmentId) return 'stride'
  return DEPARTMENT_ROLE_MAP[departmentId] || 'stride'
}
