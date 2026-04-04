/**
 * IdeaValidationPanel — inline market validation for an idea.
 * Shows validate button + model selector in footer.
 * When a report exists or is running, shows it in an expandable panel above.
 */
import { useState, useEffect, useCallback } from 'react'
import { Loader2, Search, ChevronDown, ChevronUp, BarChart3 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { ModelSelector } from '@/components/ui/ModelSelector'
import {
  triggerForIdea,
  getReport,
  getReportForIdea,
  parseReportData,
} from '@/services/MarketValidationService'
import type { ValidationReport as ValidationReportType } from '@/services/MarketValidationService'
import { ValidationReport } from '@/features/proposals/ValidationReport'

interface IdeaValidationPanelProps {
  ideaId: string | null
}

export function IdeaValidationPanel({ ideaId }: IdeaValidationPanelProps) {
  const [report, setReport] = useState<ValidationReportType | null>(null)
  const [validating, setValidating] = useState(false)
  const [model, setModel] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)

  const pollReport = useCallback(async (reportId: string) => {
    try {
      const r = await getReport(reportId)
      setReport(r)
      if (r.status === 'running') setTimeout(() => pollReport(reportId), 3000)
      else if (r.status === 'completed') setExpanded(true)
    } catch { /* ignore */ }
  }, [])

  // Load existing report on idea change
  useEffect(() => {
    if (!ideaId) { setReport(null); setExpanded(false); return }
    let cancelled = false
    ;(async () => {
      try {
        const existing = await getReportForIdea(ideaId)
        if (!cancelled && existing) {
          setReport(existing)
          if (existing.status === 'running') pollReport(existing.id)
        }
      } catch { /* no report */ }
    })()
    return () => { cancelled = true }
  }, [ideaId, pollReport])

  const handleValidate = async () => {
    if (!ideaId) return
    setValidating(true)
    setExpanded(true)
    try {
      const { report_id } = await triggerForIdea(ideaId, 'standard', model)
      setReport({ id: report_id, status: 'running' } as ValidationReportType)
      pollReport(report_id)
    } catch { /* ignore */ }
    setValidating(false)
  }

  const reportData = report ? parseReportData(report) : null
  const hasReport = report && report.status === 'completed' && reportData

  return (
    <>
      {/* Expandable validation report — sits above the controls */}
      {report && (
        <div className="border-b border-border/50">
          {/* Toggle bar */}
          <button
            onClick={() => setExpanded(e => !e)}
            className="w-full flex items-center gap-2 px-4 py-2 text-xs text-text-secondary hover:bg-bg-tertiary/30 transition-colors"
          >
            <BarChart3 size={12} className="text-accent-cyan" />
            <span className="flex-1 text-left">
              {report.status === 'running' ? 'Validation running...' :
               report.status === 'failed' ? 'Validation failed' :
               hasReport ? `Validation: ${report.recommendation?.replace(/_/g, ' ')} (${report.confidence} confidence)` :
               'Validation report'}
            </span>
            {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>

          {/* Report content */}
          {expanded && (
            <div className="px-4 pb-3 max-h-[50vh] overflow-y-auto">
              {report.status === 'running' && (
                <div className="flex items-center gap-2 py-4 text-sm text-text-tertiary">
                  <Loader2 size={14} className="animate-spin text-accent-cyan" />
                  Analysing market data...
                </div>
              )}
              {hasReport && report.recommendation && report.confidence && (
                <ValidationReport
                  report={reportData}
                  recommendation={report.recommendation}
                  confidence={report.confidence}
                  costUsd={report.cost_usd}
                  completedAt={report.completed_at}
                />
              )}
              {report.status === 'failed' && (
                <p className="text-xs text-accent-red py-2">Validation failed. Try again.</p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Controls row */}
      <div className="flex flex-wrap items-center gap-1.5 px-4 py-2">
        <ModelSelector value={model} onChange={setModel} className="w-full sm:w-36" />
        <Button variant="secondary" size="sm" onClick={handleValidate} disabled={validating || !ideaId}
          title="Run market validation on this idea" className="w-full sm:w-auto min-h-[44px]">
          {validating ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Search className="w-4 h-4 mr-1" />}
          {hasReport ? 'Re-validate' : 'Validate'}
        </Button>
      </div>
    </>
  )
}
