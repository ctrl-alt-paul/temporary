/**
 * Project stage configuration constants — stage definitions, status config,
 * task status config, and task transition mappings.
 * @module constants/projectStages
 */
import { Activity, RotateCcw } from 'lucide-react'

/** Stage definition with key, emoji, and label. */
export const PROJECT_STAGES = [
  { key: 'idea', emoji: '💡', label: 'Idea' },
  { key: 'brief', emoji: '📋', label: 'Brief' },
  { key: 'spec', emoji: '📐', label: 'Spec' },
  { key: 'design', emoji: '🎨', label: 'Design' },
  { key: 'build', emoji: '🔨', label: 'Build' },
  { key: 'test', emoji: '🧪', label: 'Test' },
  { key: 'launch', emoji: '🚀', label: 'Launch' },
  { key: 'maintain', emoji: '🔧', label: 'Maintain' },
  { key: 'grow', emoji: '📈', label: 'Grow' },
  { key: 'report', emoji: '📊', label: 'Report' },
]

/** Project-level status → display label + badge variant mapping. */
export const STATUS_CONFIG: Record<string, { label: string; variant: 'success' | 'error' | 'warning' | 'default' }> = {
  active: { label: 'Active', variant: 'success' },
  awaiting_approval: { label: 'Awaiting Approval', variant: 'warning' },
  blocked: { label: 'Blocked', variant: 'error' },
  paused: { label: 'Paused', variant: 'default' },
  archived: { label: 'Archived', variant: 'default' },
}

/** Task-level status → display label, text colour, and dot colour mapping. */
export const TASK_STATUS_CONFIG: Record<string, { label: string; colour: string; dot: string }> = {
  queued:       { label: 'Queued',       colour: 'text-text-tertiary',  dot: 'bg-text-tertiary' },
  in_progress:  { label: 'In Progress', colour: 'text-accent-cyan',    dot: 'bg-accent-cyan' },
  validating:     { label: 'Validating',   colour: 'text-accent-purple',  dot: 'bg-accent-purple' },
  pending_review: { label: 'Pending Review', colour: 'text-accent-yellow',  dot: 'bg-accent-yellow' },
  review:       { label: 'In Review',   colour: 'text-accent-yellow',  dot: 'bg-accent-yellow' },
  done:         { label: 'Done',        colour: 'text-accent-green',   dot: 'bg-accent-green' },
  blocked:      { label: 'Blocked',     colour: 'text-accent-red',     dot: 'bg-accent-red' },
  manual_in_progress: { label: 'Manual',  colour: 'text-accent-purple',  dot: 'bg-accent-purple' },
}

/** Task status → available transition actions (label, target status, icon). */
export const TASK_TRANSITIONS: Record<string, { label: string; to: string; icon: any }[]> = {
  queued:       [],
  manual_in_progress: [],
  in_progress:  [{ label: "Reset", to: "queued", icon: RotateCcw }],
  review:       [],
  blocked:      [{ label: 'Unblock', to: 'queued', icon: Activity }],
  done:         [],
}
