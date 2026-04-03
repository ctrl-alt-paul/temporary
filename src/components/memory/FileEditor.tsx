/**
 * @module FileEditor
 * In-page text editor for a single memory file. Loads the file content via
 * react-query, provides a resizable textarea, tracks dirty state, and
 * supports Cmd/Ctrl+S keyboard shortcut for saving.
 */

import { useState, useEffect, useRef, useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  FileText, Save, X, Loader2, AlertCircle, CheckCircle,
} from 'lucide-react'
import { Button } from '@/components/ui'
import { fetchMemoryFile, saveMemoryFile } from '@/services/MemoryService'
import { relativeDate } from '@/utils/memoryUtils'

export interface FileEditorProps {
  path: string
  onClose: () => void
}

export function FileEditor({ path, onClose }: FileEditorProps) {
  const queryClient = useQueryClient()
  const [content, setContent] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const { data, isLoading, error } = useQuery({
    queryKey: ['memory-file', path],
    queryFn: () => fetchMemoryFile(path),
    staleTime: 0,
  })

  useEffect(() => {
    if (data) {
      setContent(data.content)
      setDirty(false)
    }
  }, [data])

  useEffect(() => {
    textareaRef.current?.focus()
  }, [isLoading])

  const handleSave = useCallback(async () => {
    setSaveStatus('saving')
    try {
      await saveMemoryFile(path, content)
      setSaveStatus('saved')
      setDirty(false)
      queryClient.invalidateQueries({ queryKey: ['memory-file', path] })
      queryClient.invalidateQueries({ queryKey: ['memory-files'] })
      setTimeout(() => setSaveStatus('idle'), 2000)
    } catch (e) {
      setSaveStatus('error')
      setTimeout(() => setSaveStatus('idle'), 3000)
    }
  }, [path, content, queryClient])

  // Cmd/Ctrl+S to save
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault()
        if (dirty) handleSave()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [dirty, handleSave])

  return (
    <div className="flex flex-col h-full">
      {/* Editor header */}
      <div className="flex items-center gap-2 px-4 py-3 border-b border-border bg-bg-secondary shrink-0">
        <FileText className="w-4 h-4 text-accent-cyan shrink-0" />
        <span className="text-sm font-mono text-text-primary flex-1 truncate">{path}</span>
        {data?.mtime && (
          <span className="text-xs text-text-tertiary shrink-0">
            {relativeDate(data.mtime)}
          </span>
        )}
        <div className="flex items-center gap-1.5 shrink-0">
          {saveStatus === 'saved' && <CheckCircle className="w-4 h-4 text-accent-green" />}
          {saveStatus === 'error' && <AlertCircle className="w-4 h-4 text-accent-red" />}
          <Button
            variant="primary"
            size="sm"
            onClick={handleSave}
            disabled={!dirty || saveStatus === 'saving'}
            className="h-7 text-xs"
          >
            {saveStatus === 'saving'
              ? <><Loader2 className="w-3 h-3 animate-spin" /> Saving</>
              : <><Save className="w-3 h-3" /> Save</>}
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose} className="h-7 w-7 p-0">
            <X className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* Editor body */}
      <div className="flex-1 overflow-hidden">
        {isLoading && (
          <div className="flex items-center justify-center h-full text-text-tertiary">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        )}
        {error && (
          <div className="flex items-center justify-center h-full gap-2 text-accent-red text-sm">
            <AlertCircle className="w-4 h-4" />
            {(error as Error).message}
          </div>
        )}
        {!isLoading && !error && (
          <textarea
            ref={textareaRef}
            value={content}
            onChange={(e) => { setContent(e.target.value); setDirty(true) }}
            className={[
              'w-full h-full resize-none p-4 bg-bg-primary text-text-primary text-sm font-mono',
              'leading-relaxed focus:outline-none border-0',
              dirty ? 'ring-1 ring-inset ring-accent-cyan/30' : '',
            ].join(' ')}
            spellCheck={false}
          />
        )}
      </div>

      {dirty && (
        <div className="px-4 py-1.5 bg-bg-secondary border-t border-border text-xs text-text-tertiary shrink-0">
          Unsaved changes · Ctrl+S / ⌘S to save
        </div>
      )}
    </div>
  )
}
