/**
 * Shared constants for the Engine pins pill sub-modules.
 * @module features/project/settings/sections/enginePins/constants
 */
import type { BuildEngine } from '@/services/ProjectService'

export const SETTABLE_STAGES = [
  { key: 'spec', emoji: '📐', label: 'Spec' },
  { key: 'design', emoji: '🎨', label: 'Design' },
  { key: 'build', emoji: '🔨', label: 'Build' },
  { key: 'test', emoji: '🧪', label: 'Test' },
  { key: 'launch', emoji: '🚀', label: 'Launch' },
  { key: 'maintain', emoji: '🔧', label: 'Maintain' },
  { key: 'grow', emoji: '📈', label: 'Grow' },
] as const

export const ENGINE_OPTIONS: { value: BuildEngine; label: string; icon: string; desc: string }[] = [
  { value: 'openclaw', label: 'OpenClaw', icon: '🤖', desc: 'Runs via OC gateway agent. Uses your Claude subscription.' },
  { value: 'claude-code', label: 'Claude Code', icon: '⚡', desc: 'Runs via CLI. Stream-json transcripts, session resume on validation failure.' },
  { value: 'cursor', label: 'Cursor', icon: '⚡', desc: 'Runs via CLI. No streaming transcripts. Uses your Cursor plan.' },
  { value: 'auto', label: 'Auto', icon: '🔄', desc: 'spec/design/QA/ops → OpenClaw, build → Claude Code.' },
]

export type ApprovalMode = 'manual' | 'auto' | 'force_manual'
export type WireframeMode = 'off' | 'manual' | 'auto'
