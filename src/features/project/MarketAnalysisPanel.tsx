/**
 * MarketAnalysisPanel — panel for project market validation.
 * Two states: run prompt (no report) or display report (with re-run option).
 */
import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, Loader2, MessageSquare, RefreshCw, BarChart3 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { ValidationReport } from '@/features/proposals/ValidationReport'
import {
  getReportForProject,
  getReport,
  triggerForProject,
  parseReportData,
} from '@/services/MarketValidationService'
import type { ValidationReport as ValidationReportType, ValidationDepth } from '@/services/MarketValidationService'

interface MarketAnalysisPanelProps {
  projectId: string
}

export function MarketAnalysisPanel({ projectId }: MarketAnalysisPanelProps) {
  const navigate = useNavigate()
  const [report, setReport] = useState<ValidationReportType | null>(null)
  const [loading, setLoading] = useState(true)
  const [triggering, setTriggering] = useState(false)
  const [depth, setDepth] = useState<ValidationDepth>('standard')
  const [error, setError] = useState<string | null>(null)

  const pollReport = useCallback(async (reportId: string) => {
    try {
      const r = await getReport(reportId)
      setReport(r)
      if (r.status === 'running') {
        setTimeout(() => pollReport(reportId), 3000)
      }
    } catch { /* ignore */ }
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const existing = await getReportForProject(projectId)
        if (!cancelled) {
          setReport(existing)
          if (existing?.status === 'running') {
            pollReport(existing.id)
          }
        }
      } catch { /* no report */ }
      if (!cancelled) setLoading(false)
    })()
    return () => { cancelled = true }
  }, [projectId, pollReport])

  const handleRun = async () => {
    setTriggering(true)
    setError(null)
    try {
      const { report_id } = await triggerForProject(projectId, depth)
      setReport({ id: report_id, status: 'running' } as ValidationReportType)
      pollReport(report_id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to trigger validation')
    } finally {
      setTriggering(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-5 h-5 animate-spin text-accent-cyan" />
      </div>
    )
  }

  const reportData = report ? parseReportData(report) : null
  const isRunning = report?.status === 'running'
  const isCompleted = report?.status === 'completed' && reportData

  // ─── No Report — Run Prompt ───────────────────────────────────────────
  if (!report || report.status === 'failed') {
    return (
      <div className="space-y-4">
        <div className="rounded-lg bg-bg-tertiary/50 border border-border p-5 text-center space-y-3">
          <BarChart3 className="w-8 h-8 text-accent-cyan mx-auto opacity-60" />
          <h3 className="text-sm font-semibold text-text-primary">Run Market Analysis</h3>
          <p className="text-xs text-text-secondary max-w-md mx-auto">
            Validate this project against real market data — competitor analysis, demand signals,
            monetisation strategies, and risk assessment.
          </p>

          <div className="flex items-center justify-center gap-2 pt-2">
            <button
              onClick={() => setDepth('standard')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                depth === 'standard'
                  ? 'bg-accent-cyan/15 text-accent-cyan border border-accent-cyan/30'
                  : 'bg-bg-tertiary text-text-tertiary hover:text-text-secondary border border-border'
              }`}
            >
              Standard <span className="text-text-tertiary">~$0.10</span>
            </button>
            <button
              onClick={() => setDepth('deep')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                depth === 'deep'
                  ? 'bg-accent-purple/15 text-accent-purple border border-accent-purple/30'
                  : 'bg-bg-tertiary text-text-tertiary hover:text-text-secondary border border-border'
              }`}
            >
              Deep <span className="text-text-tertiary">~$0.25</span>
            </button>
          </div>

          {error && <p className="text-xs text-accent-red">{error}</p>}
          {report?.status === 'failed' && (
            <p className="text-xs text-accent-red">Previous analysis failed. Try again.</p>
          )}

          <Button onClick={handleRun} disabled={triggering} className="gap-1.5">
            {triggering ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
            Run Analysis
          </Button>
        </div>
      </div>
    )
  }

  // ─── Running State ────────────────────────────────────────────────────
  if (isRunning) {
    return (
      <div className="rounded-lg bg-bg-tertiary/50 border border-accent-cyan/20 p-5 text-center space-y-2">
        <Loader2 className="w-6 h-6 animate-spin text-accent-cyan mx-auto" />
        <p className="text-sm text-text-primary">Market analysis in progress...</p>
        <p className="text-xs text-text-tertiary">Searching market data and running AI analysis. This takes 30-60 seconds.</p>
      </div>
    )
  }

  // ─── Completed Report ─────────────────────────────────────────────────
  if (isCompleted && report.recommendation && report.confidence) {
    return (
      <div className="space-y-4">
        <ValidationReport
          report={reportData}
          recommendation={report.recommendation}
          confidence={report.confidence}
          costUsd={report.cost_usd}
          completedAt={report.completed_at}
        />

        <div className="flex items-center gap-2 pt-2">
          <Button variant="secondary" size="sm" onClick={() => navigate(`/projects/${projectId}/chat`)} className="gap-1.5">
            <MessageSquare size={14} />
            Discuss with Dex
          </Button>
          <Button variant="ghost" size="sm" onClick={handleRun} disabled={triggering} className="gap-1.5">
            {triggering ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            Re-run Analysis
          </Button>
          <Badge variant="default" className="ml-auto text-[10px]">
            {report.depth === 'deep' ? 'Deep' : 'Standard'}
          </Badge>
        </div>
      </div>
    )
  }

  return null
}
