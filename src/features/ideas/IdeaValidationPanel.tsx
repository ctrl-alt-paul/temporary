/**
 * IdeaValidationPanel — compact validation controls for Ideas Lab footer.
 * 
 * Two states:
 * 1. No report: shows a small "Validate" button (sits in the footer action row)
 * 2. Has report: shows a collapsible summary bar above the footer actions
 * 
 * The validate trigger and model selector are shown in a small popover, not inline.
 */
import { useState, useEffect, useCallback, useRef } from 'react'
import { Loader2, Search, ChevronDown, ChevronUp, BarChart3, X } from 'lucide-react'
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
import { cn } from '@/lib/utils'

interface IdeaValidationPanelProps {
  ideaId: string | null
}

// ─── Main Export: just the button for the action row ──────────────────────

export function IdeaValidateButton({ ideaId }: IdeaValidationPanelProps) {
  const [report, setReport] = useState<ValidationReportType | null>(null)
  const [validating, setValidating] = useState(false)
  const [model, setModel] = useState<string | null>(null)
  const [showPicker, setShowPicker] = useState(false)
  const pickerRef = useRef<HTMLDivElement>(null)

  const pollReport = useCallback(async (reportId: string) => {
    try {
      const r = await getReport(reportId)
      setReport(r)
      if (r.status === 'running') setTimeout(() => pollReport(reportId), 3000)
    } catch { /* ignore */ }
  }, [])

  // Load existing report
  useEffect(() => {
    if (!ideaId) { setReport(null); return }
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

  // Close picker on outside click
  useEffect(() => {
    if (!showPicker) return
    const handler = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setShowPicker(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [showPicker])

  const handleValidate = async () => {
    if (!ideaId) return
    setValidating(true)
    setShowPicker(false)
    try {
      const { report_id } = await triggerForIdea(ideaId, 'standard', model)
      setReport({ id: report_id, status: 'running' } as ValidationReportType)
      pollReport(report_id)
    } catch { /* ignore */ }
    setValidating(false)
  }

  const isRunning = report?.status === 'running'
  const hasReport = report?.status === 'completed'

  return (
    <div className="relative" ref={pickerRef}>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => setShowPicker(p => !p)}
        disabled={validating || isRunning}
        title={hasReport ? 'View/re-run market validation' : 'Run market validation'}
        className={cn(hasReport && 'border-accent-cyan/30')}
      >
        {isRunning ? (
          <Loader2 className="w-4 h-4 animate-spin mr-1" />
        ) : (
          <Search className="w-4 h-4 mr-1" />
        )}
        {isRunning ? 'Validating...' : hasReport ? 'Validated ✓' : 'Validate'}
      </Button>

      {/* Popover with model selector + go button */}
      {showPicker && (
        <div className="absolute bottom-full left-0 mb-2 w-64 rounded-lg border border-border bg-bg-secondary shadow-2xl z-50 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-secondary">Market Validation</span>
            <button onClick={() => setShowPicker(false)} className="p-1 text-text-tertiary hover:text-text-primary">
              <X size={12} />
            </button>
          </div>
          <ModelSelector value={model} onChange={setModel} className="w-full" />
          <Button variant="primary" size="sm" onClick={handleValidate} className="w-full">
            <Search className="w-4 h-4 mr-1" />
            {hasReport ? 'Re-validate' : 'Run Validation'}
          </Button>
        </div>
      )}
    </div>
  )
}

// ─── Report bar: sits above the footer when a report exists ───────────────

export function IdeaValidationReport({ ideaId }: IdeaValidationPanelProps) {
  const [report, setReport] = useState<ValidationReportType | null>(null)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    if (!ideaId) { setReport(null); setExpanded(false); return }
    let cancelled = false
    ;(async () => {
      try {
        const existing = await getReportForIdea(ideaId)
        if (!cancelled && existing && existing.status === 'completed') setReport(existing)
      } catch { /* no report */ }
    })()
    return () => { cancelled = true }
  }, [ideaId])

  const reportData = report ? parseReportData(report) : null
  if (!report || !reportData || report.status !== 'completed') return null

  return (
    <div className="border-t border-border/50">
      <button
        onClick={() => setExpanded(e => !e)}
        className="w-full flex items-center gap-2 px-4 py-2 text-xs text-text-secondary hover:bg-bg-tertiary/30 transition-colors"
      >
        <BarChart3 size={12} className="text-accent-cyan" />
        <span className="flex-1 text-left truncate">
          Validation: {report.recommendation?.replace(/_/g, ' ')} ({report.confidence} confidence)
        </span>
        {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
      </button>

      {expanded && (
        <div className="px-4 pb-3 max-h-[50vh] overflow-y-auto">
          <ValidationReport
            report={reportData}
            recommendation={report.recommendation!}
            confidence={report.confidence!}
            costUsd={report.cost_usd}
            completedAt={report.completed_at}
          />
        </div>
      )}
    </div>
  )
}
