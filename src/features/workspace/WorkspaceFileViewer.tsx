/**
 * WorkspaceFileViewer — displays file content with syntax highlighting,
 * markdown rendering, and optional inline editing when edit mode is on.
 * @module features/workspace/WorkspaceFileViewer
 */
import { useState, useEffect, useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getWorkspaceFileContent, writeWorkspaceFile } from '@/services/WorkspaceService'
import { AlertCircle, Save, X, Edit3, Clock } from 'lucide-react'
import { getFileIcon, formatSize } from './WorkspaceTree'

// ─── Date formatting ───────────────────────────────────────────────

function formatMtime(ms: number): string {
  const d = new Date(ms)
  const now = new Date()
  const date = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined })
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return `${date}, ${time}`
}

// ─── Language detection ─────────────────────────────────────────────

const LANG_MAP: Record<string, string> = {
  js: 'javascript', ts: 'typescript', tsx: 'typescript', jsx: 'javascript',
  py: 'python', rb: 'ruby', go: 'go', rs: 'rust',
  html: 'html', css: 'css', scss: 'scss',
  json: 'json', yaml: 'yaml', yml: 'yaml', toml: 'toml',
  md: 'markdown', sh: 'bash', bash: 'bash', sql: 'sql', xml: 'xml',
}

function getLanguage(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  return LANG_MAP[ext] || 'text'
}

// ─── Basic markdown renderer ────────────────────────────────────────

function renderMarkdownBasic(md: string): string {
  return md
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/^- (.+)$/gm, '<li>$1</li>')
    .replace(/(<li>.*<\/li>)/s, '<ul>$1</ul>')
    .replace(/\n\n/g, '</p><p>')
    .replace(/^(.+)$/gm, (line) => line.startsWith('<') ? line : `<p>${line}</p>`)
}

// ─── Props ──────────────────────────────────────────────────────────

interface WorkspaceFileViewerProps {
  filePath: string
  editMode: boolean
  onSaveSuccess?: () => void
}

export function WorkspaceFileViewer({ filePath, editMode, onSaveSuccess }: WorkspaceFileViewerProps) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [editContent, setEditContent] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const { data, isLoading, error } = useQuery({
    queryKey: ['workspace-file', filePath],
    queryFn: () => getWorkspaceFileContent(filePath),
    staleTime: 15_000,
  })

  // Reset editor when file changes
  useEffect(() => {
    setEditing(false)
    setSaveError(null)
  }, [filePath])

  const fileName = filePath.split('/').pop() ?? filePath
  const lang = getLanguage(fileName)

  const handleStartEdit = useCallback(() => {
    if (data?.content != null) {
      setEditContent(data.content)
      setEditing(true)
      setSaveError(null)
    }
  }, [data])

  const handleCancelEdit = useCallback(() => {
    setEditing(false)
    setSaveError(null)
  }, [])

  const handleSave = useCallback(async () => {
    setSaving(true)
    setSaveError(null)
    try {
      const result = await writeWorkspaceFile(filePath, editContent)
      if (!result.ok) {
        setSaveError(result.error ?? 'Save failed')
      } else {
        setEditing(false)
        queryClient.invalidateQueries({ queryKey: ['workspace-file', filePath] })
        queryClient.invalidateQueries({ queryKey: ['workspace-tree'] })
        onSaveSuccess?.()
      }
    } catch (err: any) {
      setSaveError(err.message ?? 'Save failed')
    } finally {
      setSaving(false)
    }
  }, [filePath, editContent, queryClient, onSaveSuccess])

  // ─── Loading / Error / Binary states ──────────────────────────────

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full text-text-tertiary">
        <div className="animate-pulse text-xs">Loading...</div>
      </div>
    )
  }

  if (error || !data) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="flex items-center gap-2 text-accent-red text-xs">
          <AlertCircle className="w-4 h-4" />
          <span>Failed to load file</span>
        </div>
      </div>
    )
  }

  if (data.binary) {
    return (
      <div className="flex items-center justify-center h-full text-text-tertiary text-xs">
        Binary file — {formatSize(data.size)}
      </div>
    )
  }

  // ─── File header ──────────────────────────────────────────────────

  const canEdit = editMode && !data.binary && !data.truncated

  return (
    <div className="h-full flex flex-col">
      {/* File header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-3 py-2 border-b border-border/50 bg-bg-tertiary/50 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {getFileIcon(fileName)}
          <span className="text-xs text-text-primary font-mono truncate">~/.openclaw/{filePath}</span>
        </div>
        <div className="flex items-center gap-3 text-[10px] text-text-tertiary shrink-0">
          <span>{formatSize(data.size)}</span>
          <span className="uppercase font-mono">{lang}</span>
          {data.mtime && (
            <span className="flex items-center gap-1" title={new Date(data.mtime).toLocaleString()}>
              <Clock className="w-3 h-3 opacity-60" />{formatMtime(data.mtime)}
            </span>
          )}
          {data.truncated && <span className="text-accent-yellow">truncated</span>}
          {canEdit && !editing && (
            <button
              onClick={handleStartEdit}
              className="flex items-center gap-1 px-2 py-1 rounded bg-accent-cyan/10 text-accent-cyan hover:bg-accent-cyan/20 transition-colors text-[10px] font-medium"
            >
              <Edit3 className="w-3 h-3" /> Edit
            </button>
          )}
        </div>
      </div>

      {/* Edit toolbar */}
      {editing && (
        <div className="flex items-center gap-2 px-3 py-1.5 border-b border-accent-cyan/20 bg-accent-cyan/5 shrink-0">
          <span className="text-[10px] text-accent-cyan font-medium">Editing</span>
          <div className="ml-auto flex items-center gap-1.5">
            {saveError && <span className="text-[10px] text-accent-red">{saveError}</span>}
            <button
              onClick={handleCancelEdit}
              className="flex items-center gap-1 px-2 py-1 rounded bg-bg-tertiary text-text-secondary hover:text-text-primary transition-colors text-[10px]"
            >
              <X className="w-3 h-3" /> Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="flex items-center gap-1 px-2 py-1 rounded bg-accent-cyan/20 text-accent-cyan hover:bg-accent-cyan/30 transition-colors text-[10px] font-medium disabled:opacity-50"
            >
              <Save className="w-3 h-3" /> {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>
      )}

      {/* Content */}
      <div className="flex-1 overflow-auto">
        {editing ? (
          <textarea
            value={editContent}
            onChange={e => setEditContent(e.target.value)}
            className="w-full h-full p-3 bg-bg-primary text-text-secondary font-mono text-[11px] leading-[1.6] resize-none outline-none border-none"
            spellCheck={false}
          />
        ) : lang === 'markdown' ? (
          <div className="p-4">
            <div
              className="prose prose-invert prose-sm max-w-none
                [&_h1]:text-base [&_h1]:font-bold [&_h1]:text-text-primary [&_h1]:mb-2 [&_h1]:mt-4
                [&_h2]:text-sm [&_h2]:font-bold [&_h2]:text-text-primary [&_h2]:mb-2 [&_h2]:mt-3
                [&_h3]:text-xs [&_h3]:font-bold [&_h3]:text-text-secondary [&_h3]:mb-1 [&_h3]:mt-2
                [&_p]:text-xs [&_p]:text-text-secondary [&_p]:leading-relaxed [&_p]:mb-2
                [&_ul]:text-xs [&_ul]:text-text-secondary [&_ul]:mb-2 [&_ul]:list-disc [&_ul]:ml-5
                [&_ol]:text-xs [&_ol]:text-text-secondary [&_ol]:mb-2 [&_ol]:list-decimal [&_ol]:ml-5
                [&_li]:mb-0.5
                [&_code]:font-mono [&_code]:text-[10px] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded [&_code]:bg-bg-tertiary [&_code]:text-accent-cyan
                [&_pre]:bg-bg-tertiary [&_pre]:rounded-md [&_pre]:p-3 [&_pre]:my-2 [&_pre]:overflow-x-auto
                [&_blockquote]:border-l-2 [&_blockquote]:border-accent-cyan/30 [&_blockquote]:pl-3 [&_blockquote]:text-text-tertiary
                [&_table]:text-xs [&_th]:px-2 [&_th]:py-1 [&_td]:px-2 [&_td]:py-1
                [&_th]:border [&_td]:border [&_th]:border-border [&_td]:border-border"
              dangerouslySetInnerHTML={{ __html: renderMarkdownBasic(data.content ?? '') }}
            />
          </div>
        ) : (
          <pre className="p-4 text-[11px] font-mono text-text-secondary leading-[1.6] whitespace-pre overflow-x-auto">
            <code>{data.content}</code>
          </pre>
        )}
      </div>
    </div>
  )
}
