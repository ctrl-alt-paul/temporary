/**
 * @module utils/modelOptions
 * Shared engine/model dropdown helpers used by StageSettingsDialog and ProjectDetail.
 */
import type { BuildEngine, EngineModelsMap, EngineModel } from '@/services/ProjectService'

/** Render model options, grouping by `group` field when present. */
export function renderModelOptions(models: EngineModel[]) {
  const hasGroups = models.some(m => m.group)
  if (!hasGroups) {
    return models.map(m => <option key={m.id} value={m.id}>{m.label}</option>)
  }
  const groups: { name: string; items: EngineModel[] }[] = []
  const seen = new Map<string, number>()
  for (const m of models) {
    const g = m.group || 'Other'
    if (seen.has(g)) groups[seen.get(g)!].items.push(m)
    else { seen.set(g, groups.length); groups.push({ name: g, items: [m] }) }
  }
  return groups.map(g => (
    <optgroup key={g.name} label={g.name}>
      {g.items.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
    </optgroup>
  ))
}

/** Resolve what models to show for a given engine. */
export function getModelsForEngine(
  engine: BuildEngine | null,
  projectEngine: BuildEngine,
  gatewayModels: EngineModel[],
  engineModelsMap: EngineModelsMap,
): EngineModel[] {
  const resolved = engine || projectEngine
  if (resolved === 'openclaw' || resolved === 'auto') return gatewayModels
  return engineModelsMap[resolved] ?? []
}

/** Resolve auto engine label for display hint. */
export function resolveAutoHint(engine: BuildEngine, stage: string): string {
  if (engine !== 'auto') return ''
  return stage === 'build' ? '→ Claude Code' : '→ OpenClaw'
}
