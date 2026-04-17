/**
 * @module dex/phaseEFlags
 * Runtime feature flags for Phase E behaviours. Each flag has a documented
 * default; the Settings UI can override via dex_settings rows.
 *
 * Flags are read defensively on every call (no cache) so a CEO toggle in the
 * Settings UI takes effect immediately without a server restart.
 *
 * Spec: docs/dex/phase-e/12-migration-rollout.md §3
 */
import * as settings from './settingsService.js'

/**
 * Flag inventory with documented defaults (from §12 §3).
 *
 * FLAG_DEFAULTS values are serialised to JSON when written to dex_settings;
 * settings.get returns parsed values so booleans round-trip naturally.
 */
export const FLAGS = {
  TIER_RESOLVER_ENABLED: 'phase_e.tier_resolver.enabled',
  QUALITY_FLOOR_VETO_ENABLED: 'phase_e.quality_floor_veto.enabled',
  VALIDATORS_ENABLED: 'phase_e.validators.enabled',
  PLANNER_ENABLED: 'phase_e.planner.enabled',
  AUTONOMY_JSON_ENABLED: 'phase_e.autonomy_json.enabled',
  README_RULE_NEW: 'phase_e.readme_rule.new',
}

const DEFAULTS = {
  [FLAGS.TIER_RESOLVER_ENABLED]: true,
  [FLAGS.QUALITY_FLOOR_VETO_ENABLED]: true,
  [FLAGS.VALIDATORS_ENABLED]: true,
  [FLAGS.PLANNER_ENABLED]: true,
  [FLAGS.AUTONOMY_JSON_ENABLED]: false,  // off initially per §12 §3
  [FLAGS.README_RULE_NEW]: true,
}

/**
 * Read a Phase E flag. Returns the CEO-set value if present, else the
 * documented default. Unknown flag names return false (fail-closed).
 *
 * @param {string} flag              flag key (use FLAGS constants)
 * @returns {boolean}
 */
export function isEnabled(flag) {
  if (!(flag in DEFAULTS)) return false
  const value = settings.get(flag, DEFAULTS[flag])
  return value === true
}

/**
 * Get the documented default for a flag. Useful for the Settings UI to show
 * "currently default" vs "CEO-overridden" state.
 *
 * @param {string} flag
 * @returns {boolean|undefined}
 */
export function getDefault(flag) {
  return DEFAULTS[flag]
}
