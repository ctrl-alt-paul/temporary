/**
 * @module server/services/analyticsService
 * Project analytics — SQL aggregation for task metrics, cost, and quality scores.
 * Extracted from projectService.js (R31).
 */
import { getDb } from '../db/sqlite.js'

/**
 * Get project analytics data from DB. No LLM calls — pure SQL aggregation.
 */
export function getProjectAnalytics(projectId) {
  const db = getDb()

  // Summary metrics
  const summary = db.prepare(`
    SELECT
      COUNT(*) as total_tasks,
      SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) as done_tasks,
      SUM(CASE WHEN status = 'blocked' THEN 1 ELSE 0 END) as blocked_tasks,
      SUM(CASE WHEN status = 'queued' THEN 1 ELSE 0 END) as queued_tasks
    FROM tasks WHERE project_id = ?
  `).get(projectId)

  // Cost + token totals from attempts
  const costs = db.prepare(`
    SELECT
      COALESCE(SUM(tra.cost_usd), 0) as total_cost,
      COALESCE(SUM(tra.tokens_input), 0) as total_tokens_input,
      COALESCE(SUM(tra.tokens_output), 0) as total_tokens_output,
      COUNT(*) as total_attempts
    FROM task_run_attempts tra
    JOIN tasks t ON t.id = tra.task_id
    WHERE t.project_id = ?
  `).get(projectId)

  // Duration: first started to last completed
  const duration = db.prepare(`
    SELECT
      MIN(tra.started_at) as first_started,
      MAX(tra.completed_at) as last_completed
    FROM task_run_attempts tra
    JOIN tasks t ON t.id = tra.task_id
    WHERE t.project_id = ?
  `).get(projectId)

  // First-pass rate: tasks where attempt 1 completed successfully (no retry needed)
  const firstPass = db.prepare(`
    SELECT COUNT(DISTINCT t.id) as first_pass_count
    FROM tasks t
    WHERE t.project_id = ? AND t.status = 'done'
    AND (SELECT MAX(attempt) FROM task_run_attempts WHERE task_id = t.id AND status = 'completed') = 1
  `).get(projectId)

  // Stage breakdown
  const stageBreakdown = db.prepare(`
    SELECT
      t.stage,
      COUNT(*) as task_count,
      SUM(CASE WHEN t.status = 'done' THEN 1 ELSE 0 END) as done_count,
      COALESCE(SUM(tra_agg.cost), 0) as stage_cost,
      COALESCE(SUM(tra_agg.tokens_out), 0) as stage_tokens,
      COALESCE(AVG(tra_agg.duration_s), 0) as avg_duration_s,
      SUM(CASE WHEN t.status = 'done' AND tra_agg.max_attempt = 1 THEN 1 ELSE 0 END) as first_pass_count
    FROM tasks t
    LEFT JOIN (
      SELECT task_id,
        SUM(cost_usd) as cost,
        SUM(tokens_output) as tokens_out,
        CAST((julianday(MAX(completed_at)) - julianday(MIN(started_at))) * 86400 AS INTEGER) as duration_s,
        MAX(attempt) as max_attempt
      FROM task_run_attempts GROUP BY task_id
    ) tra_agg ON tra_agg.task_id = t.id
    WHERE t.project_id = ?
    GROUP BY t.stage
    ORDER BY CASE t.stage
      WHEN 'spec' THEN 1 WHEN 'design' THEN 2 WHEN 'build' THEN 3
      WHEN 'test' THEN 4 WHEN 'launch' THEN 5 WHEN 'maintain' THEN 6 WHEN 'grow' THEN 7
    END
  `).all(projectId)

  // Engine breakdown (with first-pass rate)
  const engineBreakdown = db.prepare(`
    SELECT
      eng.engine,
      eng.task_count,
      eng.total_cost,
      eng.avg_cost,
      eng.avg_duration_s,
      eng.first_pass_count
    FROM (
      SELECT
        CASE
          WHEN tra.session_key LIKE 'cli:claude-code:%' THEN 'Claude Code'
          WHEN tra.session_key LIKE 'cli:cursor:%' THEN 'Cursor'
          ELSE 'OpenClaw'
        END as engine,
        COUNT(DISTINCT t.id) as task_count,
        COALESCE(SUM(tra.cost_usd), 0) as total_cost,
        COALESCE(AVG(tra.cost_usd), 0) as avg_cost,
        COALESCE(AVG(
          CAST((julianday(tra.completed_at) - julianday(tra.started_at)) * 86400 AS INTEGER)
        ), 0) as avg_duration_s,
        SUM(CASE WHEN tra.attempt = 1 AND tra.status = 'completed' AND t.status = 'done' THEN 1 ELSE 0 END) as first_pass_count
      FROM task_run_attempts tra
      JOIN tasks t ON t.id = tra.task_id
      WHERE t.project_id = ? AND tra.status = 'completed'
      GROUP BY engine
    ) eng
  `).all(projectId)

  // Task details with attempt info
  const taskDetails = db.prepare(`
    SELECT
      t.id, t.title, t.stage, t.status, t.department_id,
      t.engine_override, t.model_override,
      (SELECT COUNT(*) FROM task_run_attempts WHERE task_id = t.id) as attempt_count,
      (SELECT SUM(cost_usd) FROM task_run_attempts WHERE task_id = t.id) as task_cost,
      (SELECT SUM(tokens_output) FROM task_run_attempts WHERE task_id = t.id) as task_tokens,
      (SELECT MIN(started_at) FROM task_run_attempts WHERE task_id = t.id) as started_at,
      (SELECT MAX(completed_at) FROM task_run_attempts WHERE task_id = t.id) as completed_at,
      (SELECT session_key FROM task_run_attempts WHERE task_id = t.id ORDER BY attempt DESC LIMIT 1) as last_session_key
    FROM tasks t
    WHERE t.project_id = ? AND t.status != 'queued'
    ORDER BY t.sort_order ASC, t.created_at ASC
  `).all(projectId)

  // Quality score
  const qualityTasks = db.prepare(`
    SELECT t.id, t.status,
      (SELECT MAX(attempt) FROM task_run_attempts WHERE task_id = t.id AND status = 'completed') as max_attempt,
      (SELECT COUNT(*) FROM task_run_attempts WHERE task_id = t.id AND status = 'completed') as completed_attempts
    FROM tasks t
    WHERE t.project_id = ? AND t.status IN ('done', 'blocked')
  `).all(projectId)

  let qualityScoreSum = 0
  let qualityCount = 0
  for (const qt of qualityTasks) {
    if (qt.status === 'blocked') {
      qualityScoreSum += 1
    } else if (qt.max_attempt === 1) {
      qualityScoreSum += 5  // first pass
    } else if (qt.completed_attempts <= 2) {
      qualityScoreSum += 4  // resumed and fixed
    } else {
      qualityScoreSum += 3  // retried and passed
    }
    qualityCount++
  }

  const completionRate = summary.total_tasks > 0 ? summary.done_tasks / summary.total_tasks : 0
  const firstPassRate = summary.done_tasks > 0 ? (firstPass?.first_pass_count || 0) / summary.done_tasks : 0

  let totalDurationS = 0
  if (duration?.first_started && duration?.last_completed) {
    totalDurationS = Math.round(
      (new Date(duration.last_completed).getTime() - new Date(duration.first_started).getTime()) / 1000
    )
  }

  return {
    summary: {
      total_tasks: summary.total_tasks,
      done_tasks: summary.done_tasks,
      blocked_tasks: summary.blocked_tasks,
      queued_tasks: summary.queued_tasks,
      total_cost: costs.total_cost,
      total_tokens_input: costs.total_tokens_input,
      total_tokens_output: costs.total_tokens_output,
      total_attempts: costs.total_attempts,
      total_duration_s: totalDurationS,
      completion_rate: completionRate,
      first_pass_rate: firstPassRate,
      quality_score: qualityCount > 0 ? qualityScoreSum / qualityCount : 0,
    },
    stages: stageBreakdown,
    engines: engineBreakdown,
    tasks: taskDetails,
  }
}
