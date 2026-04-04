/**
 * IdeaValidationPanel — inline market validation for an idea.
 * Shows model selector, validate button, and report results.
 */
import { useState, useEffect, useCallback } from 'react'
import { Loader2, Search } from 'lucide-react'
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
  const [showPanel, setShowPanel] = useState(false)

  const pollReport = useCallback(async (reportId: string) => {
    try {
      const r = await getReport(reportId)
      setReport(r)
      if (r.status === 'running') setTimeout(() => pollReport(reportId), 3000)
    } catch { /* ignore */ }
  }, [])

  useEffect(() => {
    if (!ideaId) { setReport(null); setShowPanel(false); return }
    let cancelled = false
    ;(async () => {
      try {
        const existing = await getReportForIdea(ideaId)
        if (!cancelled && existing) {
          setReport(existing)
          setShowPanel(true)
          if (existing.status === 'running') pollReport(existing.id)
        }
      } catch { /* no report */ }
    })()
    return () => { cancelled = true }
  }, [ideaId, pollReport])

  const handleValidate = async () => {
    if (!ideaId) return
    setValidating(true)
    setShowPanel(true)
    try {
      const { report_id } = await triggerForIdea(ideaId, 'standard', model)
      setReport({ id: report_id, status: 'running' } as ValidationReportType)
      pollReport(report_id)
    } catch { /* ignore */ }
    setValidating(false)
  }

  const reportData = report ? parseReportData(report) : null

  return (
    <>
      {/* Expandable validation results */}
      {showPanel && (
        <div className="px-4 py-3 border-b border-border/50 space-y-3 max-h-[300px] overflow-y-auto">
          {report?.status === 'running' && (
            <div className="flex items-center gap-2 text-sm text-text-tertiary">
              <Loader2 size={14} className="animate-spin text-accent-cyan" />
              Validation running...
            </div>
          )}
          {reportData && report?.status === 'completed' && report.recommendation && report.confidence && (
            <ValidationReport
              report={reportData}
              recommendation={report.recommendation}
              confidence={report.confidence}
              costUsd={report.cost_usd}
              completedAt={report.completed_at}
            />
          )}
          {report?.status === 'failed' && (
            <p className="text-xs text-accent-red">Validation failed. Try again.</p>
          )}
        </div>
      )}

      {/* Controls */}
      <div className="flex items-center gap-1.5">
        <ModelSelector value={model} onChange={setModel} className="w-36" />
        <Button variant="secondary" size="sm" onClick={handleValidate} disabled={validating}
          title="Run market validation on this idea">
          {validating ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Search className="w-4 h-4 mr-1" />}
          Validate
        </Button>
      </div>
    </>
  )
}
