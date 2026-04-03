// Pipeline log types — log entries and run metadata for pipeline execution views.

export interface PipelineLogEntry {
  time: string
  event: string
  message?: string
  taskId?: string
  title?: string
  stage?: string
  attempt?: number
  maxAttempts?: number
  feedback?: string
  commitHash?: string
  costUsd?: number
  tokensInput?: number
  tokensOutput?: number
  error?: string
  reason?: string
  from?: string
  to?: string
  fromStage?: string
  tasksCompleted?: number
  totalCost?: number
  elapsed?: number
  recommendation?: string
  bugCount?: number
  round?: number
  autoResume?: boolean
  resumeFromStage?: string
  fixTaskIds?: string[]
  qaTaskId?: string
}

export interface PipelineRun {
  id: string
  project_id: string
  status: 'running' | 'paused' | 'complete' | 'error' | 'cancelled'
  current_stage: string
  from_stage: string
  tasks_completed: number
  stages_completed: number
  total_cost_usd: number
  error: string | null
  log: PipelineLogEntry[]
  started_at: string
  updated_at: string
  completed_at: string | null
}
