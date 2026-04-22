/**
 * Preset service — typed wrappers for the workflow-preset endpoints
 * introduced in P2b.
 *
 * Backs the PresetBar + PresetDiffModal at
 * src/features/project/settings/presets/. Source of truth for bundle
 * values lives server-side in `dex_settings.workflow_presets`; this
 * module is purely a transport layer.
 *
 * Spec: docs/dex/phase-2-projects-settings/04-presets.md;
 *       docs/dex/phase-2-projects-settings/06-backend-contract.md.
 * @module services/PresetService
 */
import { fetchJson } from '@/services/apiClient'

export type PresetName = 'production' | 'smoke' | 'background' | 'off-hours'

export interface TimeoutBundle { enabled: boolean; minutes: number }
export interface RetryBundle { enabled: boolean; max: number }

export interface PresetBundle {
  autonomy?: 'manual' | 'supervised' | 'autonomous' | 'continuous'
  stage_approval?: 'manual' | 'auto' | 'force_manual'
  qa_routing_test?: 'pause' | 'auto'
  qa_routing_all?: 'pause' | 'auto'
  wireframe_design?: 'off' | 'manual' | 'auto'
  auto_run_qa_fixes?: 'auto' | 'escalate'
  timeout?: TimeoutBundle
  auto_retry?: RetryBundle
  notification_mode?: 'notify_auto_proceed' | 'pause_on_issue' | 'silent_auto_proceed'
  reports_mode?: 'final_only' | 'every_stage' | 'off'
  qa_block_mode?: 'pause_until_authority' | 'auto_fix'
}

export interface PresetApplyResult {
  ok: boolean
  partial: boolean
  audit_id: string | null
  applied: string[]
  failed: { step: string; error: string }[]
}

/** Read the 4 locked bundles from the server (DB-resident; falls back to PRESET_DEFAULTS module-side). */
export async function getWorkflowPresets(): Promise<Record<PresetName, PresetBundle>> {
  const data = await fetchJson<{ presets: Record<PresetName, PresetBundle> }>(`/pipeline/workflow-presets`)
  return data.presets
}

/** Fire the orchestrator against a project. Always returns HTTP 200 on valid preset names; inspect body.ok + body.partial for the result shape. */
export async function applyPreset(projectId: string, preset: PresetName): Promise<PresetApplyResult> {
  return fetchJson(`/pipeline/projects/${projectId}/apply-preset`, {
    method: 'POST',
    body: JSON.stringify({ preset }),
  })
}

export const PRESET_LABELS: Record<PresetName, { title: string; subtitle: string }> = {
  production: { title: 'Production', subtitle: 'Tight control — CEO reviews every step' },
  smoke: { title: 'Smoke', subtitle: 'Throwaway runs — maximum automation' },
  background: { title: 'Background', subtitle: 'Long-running — alert on issues only' },
  'off-hours': { title: 'Off-hours', subtitle: 'Overnight batches — quiet hours honoured' },
}

export const PRESET_ORDER: PresetName[] = ['production', 'smoke', 'background', 'off-hours']
