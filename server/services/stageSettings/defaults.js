// Default shape for a stage setting. Used when no row exists in
// project_stage_settings for a given (project, stage) pair.

export function defaultStageSetting() {
  return {
    model_override: null,
    approval_mode: 'manual',
    qa_bug_routing: 'pause',
    wireframe_mode: 'manual',
    engine_override: null,
    model_engine_override: null,
    min_tier_override: null,
  }
}
