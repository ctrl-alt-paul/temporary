/**
 * Import Project Modal — GitHub or local path import with scan assessment.
 * Supports Claude Code (full AI scan) and Basic (fast filesystem) modes.
 * Shows elapsed timer during scan with skip-to-basic option.
 */
import { useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Loader2, Github, FolderOpen, AlertTriangle, CheckCircle2, AlertCircle, FileSearch } from 'lucide-react'
import { checkImportDuplicate, scanCodebase, scanGithubRepo, importFromGithub, importFromLocal } from '@/services/ProjectService'
import type { ImportAssessment } from '@/services/ProjectService'
import { cn } from '@/lib/utils'

type ImportSource = 'github' | 'local'
type ImportStage = 'build' | 'test' | 'launch' | 'maintain'

const STAGE_OPTIONS: { value: ImportStage; label: string; description: string }[] = [
  { value: 'build', label: '🔨 Build', description: 'Continue building this project' },
  { value: 'test', label: '🧪 Test', description: 'Built but needs testing' },
  { value: 'launch', label: '🚀 Launch', description: 'Tested, ready to ship' },
  { value: 'maintain', label: '🔧 Maintain', description: 'In production, needs features/fixes' },
]

interface Props {
  open: boolean
  onClose: () => void
  onImported: (projectId: string) => void
}

export function ImportProjectModal({ open, onClose, onImported }: Props) {
  const [source, setSource] = useState<ImportSource>('github')
  const [input, setInput] = useState('')
  const [name, setName] = useState('')
  const [stage, setStage] = useState<ImportStage>('maintain')
  const [assessment, setAssessment] = useState<ImportAssessment | null>(null)
  const [scanning, setScanning] = useState(false)
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null)

  const reset = () => {
    setInput('')
    setName('')
    setStage('maintain')
    setAssessment(null)
    setScanning(false)
    setImporting(false)
    setError(null)
    setDuplicateWarning(null)
  }

  const handleScan = async () => {
    setError(null)
    setDuplicateWarning(null)

    // Check duplicates first
    try {
      const dup = await checkImportDuplicate({
        path: source === 'local' ? input : undefined,
        githubRepo: source === 'github' ? input : undefined,
      })
      if (dup.duplicate) {
        setDuplicateWarning(`This project is already managed by PS as "${dup.existingProject?.name}"`)
        return
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
      return
    }

    // Start scanning
    setScanning(true)
    setAssessment(null)

    try {
      let resultAssessment: ImportAssessment

      if (source === 'github') {
        const result = await scanGithubRepo(input, 'basic')
        resultAssessment = result.assessment
      } else {
        const result = await scanCodebase(input, 'basic')
        resultAssessment = result.assessment
      }

      setAssessment(resultAssessment)

      // Auto-derive name
      if (!name) {
        const derived = input.split('/').filter(Boolean).pop()?.replace(/\.git$/, '') || 'Imported Project'
        setName(derived)
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setScanning(false)
    }
  }

  const handleImport = async () => {
    if (!assessment) return
    setImporting(true)
    setError(null)

    try {
      let project: any
      if (source === 'github') {
        const result = await importFromGithub({
          repoUrl: input,
          name: name || undefined,
          assessment,
          startStage: stage,
        })
        project = result.project
      } else {
        const result = await importFromLocal({
          path: input,
          name: name || undefined,
          assessment,
          startStage: stage,
        })
        project = result.project
      }
      onImported(project.id)
      reset()
      onClose()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setImporting(false)
    }
  }

  const severityIcon = (severity: string) => {
    switch (severity) {
      case 'high': return <AlertCircle className="w-3 h-3 text-accent-red" />
      case 'medium': return <AlertTriangle className="w-3 h-3 text-accent-yellow" />
      default: return <CheckCircle2 className="w-3 h-3 text-accent-green" />
    }
  }

  return (
    <Modal open={open} onClose={() => { reset(); onClose() }} title="📥 Import Project" className="max-w-lg">
      <div className="space-y-5 p-1">
        {/* Source selector */}
        <div className="flex gap-2">
          <button
            onClick={() => { setSource('github'); setAssessment(null); setError(null) }}
            className={cn(
              'flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium transition-all',
              source === 'github'
                ? 'bg-accent-cyan/15 text-accent-cyan ring-1 ring-accent-cyan/30'
                : 'bg-bg-tertiary text-text-tertiary hover:text-text-secondary'
            )}
          >
            <Github className="w-4 h-4" /> GitHub
          </button>
          <button
            onClick={() => { setSource('local'); setAssessment(null); setError(null) }}
            className={cn(
              'flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium transition-all',
              source === 'local'
                ? 'bg-accent-cyan/15 text-accent-cyan ring-1 ring-accent-cyan/30'
                : 'bg-bg-tertiary text-text-tertiary hover:text-text-secondary'
            )}
          >
            <FolderOpen className="w-4 h-4" /> Local Path
          </button>
        </div>

        {/* Input */}
        <div>
          <label className="block text-[11px] text-text-tertiary font-medium mb-1.5">
            {source === 'github' ? 'GitHub URL or owner/repo' : 'Local directory path'}
          </label>
          <input
            type="text"
            value={input}
            onChange={e => { setInput(e.target.value); setAssessment(null); setError(null); setDuplicateWarning(null) }}
            placeholder={source === 'github' ? 'ctrl-alt-paul/my-app' : '/home/paul/Projects/my-app'}
            className="w-full bg-bg-tertiary border border-border rounded-lg px-3 py-2 text-sm text-text-primary placeholder:text-text-tertiary/40 focus:outline-none focus:border-accent-cyan/50"
          />
        </div>

        {/* Duplicate warning */}
        {duplicateWarning && (
          <div className="flex items-start gap-2 p-3 rounded-lg bg-accent-yellow/10 border border-accent-yellow/20">
            <AlertTriangle className="w-4 h-4 text-accent-yellow shrink-0 mt-0.5" />
            <p className="text-xs text-accent-yellow">{duplicateWarning}</p>
          </div>
        )}

        {/* Scanning state */}
        {scanning && (
          <div className="p-4 rounded-lg bg-bg-tertiary/50 border border-accent-cyan/20">
            <div className="flex items-center gap-2">
              <Loader2 className="w-4 h-4 text-accent-cyan animate-spin" />
              <span className="text-xs font-medium text-text-primary">Scanning project files…</span>
            </div>
          </div>
        )}

        {/* Scan button */}
        {!assessment && !scanning && (
          <Button
            variant="primary"
            size="sm"
            onClick={handleScan}
            disabled={!input.trim()}
            className="w-full"
          >
            <FileSearch className="w-3.5 h-3.5 mr-1.5" /> Scan Project
          </Button>
        )}

        {/* Error */}
        {error && (
          <div className="flex items-start gap-2 p-3 rounded-lg bg-accent-red/10 border border-accent-red/20">
            <AlertCircle className="w-4 h-4 text-accent-red shrink-0 mt-0.5" />
            <p className="text-xs text-accent-red">{error}</p>
          </div>
        )}

        {/* Assessment results */}
        {assessment && (
          <div className="space-y-4">
            {/* Tech stack badges */}
            {assessment.tech_stack?.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {assessment.tech_stack.map((t, i) => (
                  <span key={i} className="text-[9px] font-medium px-1.5 py-0.5 rounded bg-accent-green/10 text-accent-green">{t}</span>
                ))}
              </div>
            )}

            {/* Stats row */}
            <div className="grid grid-cols-4 gap-2">
              <div className="p-2 rounded-lg bg-bg-tertiary/50 text-center">
                <p className="text-sm font-bold text-text-primary">{assessment.file_count}</p>
                <p className="text-[9px] text-text-tertiary">Files</p>
              </div>
              <div className="p-2 rounded-lg bg-bg-tertiary/50 text-center">
                <p className="text-sm font-bold text-text-primary">{assessment.dependencies?.production || 0}</p>
                <p className="text-[9px] text-text-tertiary">Deps</p>
              </div>
              <div className="p-2 rounded-lg bg-bg-tertiary/50 text-center">
                <p className="text-sm font-bold text-text-primary capitalize">{assessment.test_coverage}</p>
                <p className="text-[9px] text-text-tertiary">Tests</p>
              </div>
              <div className="p-2 rounded-lg bg-bg-tertiary/50 text-center">
                <p className="text-sm font-bold text-text-primary capitalize">{assessment.runtime_type}</p>
                <p className="text-[9px] text-text-tertiary">Type</p>
              </div>
            </div>

            {/* Issues */}
            {assessment.issues?.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-text-tertiary uppercase tracking-wider">Issues Found</p>
                {assessment.issues.map((issue, i) => (
                  <div key={i} className="flex items-start gap-2 text-xs text-text-secondary">
                    {severityIcon(issue.severity)}
                    <span>{issue.issue}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Suggestions */}
            {assessment.suggested_actions?.length > 0 && (
              <div className="text-[11px] text-text-tertiary">
                <span className="font-medium">Suggested: </span>
                {assessment.suggested_actions.join(' → ')}
              </div>
            )}


            {/* Name */}
            <div>
              <label className="block text-[11px] text-text-tertiary font-medium mb-1.5">Project name</label>
              <input
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                className="w-full bg-bg-tertiary border border-border rounded-lg px-3 py-2 text-sm text-text-primary focus:outline-none focus:border-accent-cyan/50"
              />
            </div>

            {/* Stage selector */}
            <div>
              <label className="block text-[11px] text-text-tertiary font-medium mb-1.5">Starting stage</label>
              <div className="grid grid-cols-2 gap-1.5">
                {STAGE_OPTIONS.map(opt => (
                  <button
                    key={opt.value}
                    onClick={() => setStage(opt.value)}
                    className={cn(
                      'px-3 py-2 rounded-lg text-left transition-all',
                      stage === opt.value
                        ? 'bg-accent-cyan/15 ring-1 ring-accent-cyan/30'
                        : 'bg-bg-tertiary hover:bg-bg-tertiary/80'
                    )}
                  >
                    <p className={cn('text-xs font-medium', stage === opt.value ? 'text-accent-cyan' : 'text-text-primary')}>
                      {opt.label}
                    </p>
                    <p className="text-[10px] text-text-tertiary mt-0.5">{opt.description}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* Info about post-import assessment */}
            <div className="p-2.5 rounded-lg bg-accent-cyan/5 border border-accent-cyan/10">
              <p className="text-[10px] text-text-tertiary">
                💡 After import, a <span className="text-accent-cyan font-medium">Codebase Assessment</span> task will be queued. Run it to get a full AI analysis of the project.
              </p>
            </div>

            {/* Import button */}
            <Button
              variant="primary"
              size="sm"
              onClick={handleImport}
              disabled={importing || !name.trim()}
              className="w-full"
            >
              {importing ? (
                <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Importing…</>
              ) : (
                '📥 Import Project'
              )}
            </Button>
          </div>
        )}
      </div>
    </Modal>
  )
}
