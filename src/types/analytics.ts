// Analytics page types.

export interface ProjectSummary {
  id: string
  name: string
  stage: string
  status: string
  build_engine: string
  total_cost: number
  total_tokens: number
  total_tasks: number
  done_tasks: number
  quality_score: number
  duration_s: number
}
