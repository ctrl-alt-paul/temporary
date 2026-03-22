import { useState, useEffect, useRef, useCallback } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Search, FileText, Brain, RefreshCw, Save, X, ChevronRight,
  Clock, Database, Cpu, AlertCircle, Loader2, CheckCircle, Edit3,
} from 'lucide-react'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, Badge, Button, Input } from '@/components/ui'
import {
  fetchMemoryStatus,
  searchMemory,
  fetchMemoryFiles,
  fetchMemoryFile,
  saveMemoryFile,
  reindexMemory,
  type SearchResult,
  type MemoryFile,
} from '@/services/MemoryService'

// ── Helpers ──────────────────────────────────────────────────────────────────

function relativeDate(iso: string | null): string {
  if (!iso) return 'unknown'
  const d = new Date(iso)
  const now = new Date()
  const diffMs = now.getTime() - d.getTime()
  const diffDays = Math.floor(diffMs / 86400000)
  if (diffDays === 0) return 'today'
  if (diffDays === 1) return 'yesterday'
  if (diffDays < 7) return `${diffDays}d ago`
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`
  return `${Math.floor(diffDays / 30)}mo ago`
}

function staleness(mtime: string | null): 'fresh' | 'aging' | 'stale' {
  if (!mtime) return 'stale'
  const diffDays = (Date.now() - new Date(mtime).getTime()) / 86400000
  if (diffDays < 7) return 'fresh'
  if (diffDays < 21) return 'aging'
  return 'stale'
}

function uriToRelPath(uri: string): string {
  return uri.replace(/^qmd:\/\/workspace\//, '')
}

// ── Sub-components ────────────────────────────────────────────────────────────

function HealthBar({ status, onReindex, reindexing }: {
  status: Awaited<ReturnType<typeof fetchMemoryStatus>> | undefined
  onReindex: () => void
  reindexing: boolean
}) {
  if (!status) return null
  return (
    <div className="flex items-center gap-4 px-4 py-2.5 bg-bg-secondary border border-border rounded-lg text-xs text-text-secondary flex-wrap">
      <div className="flex items-center gap-1.5">
        <Database className="w-3.5 h-3.5 text-accent-cyan" />
        <span className="text-text-primary font-medium">{status.totalDocs ?? '—'}</span>
        <span>docs</span>
      </div>
      <div className="flex items-center gap-1.5">
        <Brain className="w-3.5 h-3.5 text-accent-purple" />
        <span className="text-text-primary font-medium">{status.totalVectors ?? '—'}</span>
        <span>vectors</span>
      </div>
      <div className="flex items-center gap-1.5">
        <Clock className="w-3.5 h-3.5 text-text-tertiary" />
        <span>updated {status.lastUpdated ?? '—'}</span>
      </div>
      <div className="flex items-center gap-1.5">
        <Cpu className="w-3.5 h-3.5 text-text-tertiary" />
        <span>{status.gpu?.includes('none') ? 'CPU only' : status.gpu ?? '—'}</span>
      </div>
      {status.indexSizeKb && (
        <span className="text-text-tertiary">{status.indexSizeKb}</span>
      )}
      <div className="ml-auto">
        <Button
          variant="ghost"
          size="sm"
          onClick={onReindex}
          disabled={reindexing}
          className="h-7 text-xs"
        >
          {reindexing
            ? <><Loader2 className="w-3 h-3 animate-spin" /> Indexing…</>
            : <><RefreshCw className="w-3 h-3" /> Re-index</>}
        </Button>
      </div>
    </div>
  )
}

function SearchResultCard({ result, onOpen }: { result: SearchResult; onOpen: (path: string) => void }) {
  const relPath = uriToRelPath(result.uri)
  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      className="p-3 border border-border rounded-lg hover:border-accent-cyan/40 hover:bg-bg-secondary/50 cursor-pointer transition-colors"
      onClick={() => onOpen(relPath)}
    >
      <div className="flex items-center justify-between mb-1.5 gap-2">
        <span className="text-xs font-mono text-accent-cyan truncate">{relPath}</span>
        {result.score && (
          <Badge variant="info" className="shrink-0">{result.score}</Badge>
        )}
      </div>
      <p className="text-sm text-text-secondary leading-relaxed line-clamp-3 whitespace-pre-wrap">
        {result.snippet || <span className="italic text-text-tertiary">No preview</span>}
      </p>
    </motion.div>
  )
}

function FileRow({ file, onOpen }: { file: MemoryFile; onOpen: (path: string) => void }) {
  const stale = staleness(file.mtime)
  const staleMap = {
    fresh: { colour: 'text-accent-green', label: relativeDate(file.mtime) },
    aging: { colour: 'text-accent-yellow', label: relativeDate(file.mtime) },
    stale: { colour: 'text-accent-red', label: relativeDate(file.mtime) },
  }
  const { colour, label } = staleMap[stale]
  const isDaily = file.path.startsWith('memory/202')

  return (
    <div
      className="flex items-center gap-3 px-3 py-2.5 hover:bg-bg-secondary cursor-pointer rounded transition-colors group"
      onClick={() => onOpen(file.path)}
    >
      <FileText className={`w-4 h-4 shrink-0 ${isDaily ? 'text-text-tertiary' : 'text-accent-cyan'}`} />
      <div className="flex-1 min-w-0">
        <span className="text-sm text-text-primary truncate block">{file.path}</span>
      </div>
      <span className={`text-xs shrink-0 ${colour}`}>{label}</span>
      <ChevronRight className="w-3.5 h-3.5 text-text-tertiary opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
    </div>
  )
}

function FileEditor({ path, onClose }: { path: string; onClose: () => void }) {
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

// ── Main page ─────────────────────────────────────────────────────────────────

export default function Memory() {
  const queryClient = useQueryClient()
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [activeFile, setActiveFile] = useState<string | null>(null)
  const [reindexSuccess, setReindexSuccess] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Debounce search
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => setDebouncedQuery(searchQuery), 400)
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current) }
  }, [searchQuery])

  const { data: status, isLoading: statusLoading } = useQuery({
    queryKey: ['memory-status'],
    queryFn: fetchMemoryStatus,
    staleTime: 30000,
    refetchInterval: 60000,
  })

  const { data: filesData, isLoading: filesLoading } = useQuery({
    queryKey: ['memory-files'],
    queryFn: fetchMemoryFiles,
    staleTime: 30000,
  })

  const { data: searchData, isLoading: searching } = useQuery({
    queryKey: ['memory-search', debouncedQuery],
    queryFn: () => searchMemory(debouncedQuery),
    enabled: debouncedQuery.trim().length > 1,
    staleTime: 10000,
  })

  const reindexMutation = useMutation({
    mutationFn: reindexMemory,
    onSuccess: () => {
      setReindexSuccess(true)
      setTimeout(() => setReindexSuccess(false), 3000)
      queryClient.invalidateQueries({ queryKey: ['memory-status'] })
      queryClient.invalidateQueries({ queryKey: ['memory-files'] })
    },
  })

  const isSearching = debouncedQuery.trim().length > 1
  const showEditor = activeFile !== null

  return (
    <PageContainer>
      <PageHeader
        title="Memory"
        description="Search, browse, and edit Dex's memory files"
      />

      <div className="space-y-4">
        {/* Health bar */}
        {statusLoading ? (
          <div className="h-10 bg-bg-secondary rounded-lg animate-pulse" />
        ) : (
          <HealthBar
            status={status}
            onReindex={() => reindexMutation.mutate()}
            reindexing={reindexMutation.isPending}
          />
        )}

        {reindexSuccess && (
          <div className="flex items-center gap-2 text-sm text-accent-green px-1">
            <CheckCircle className="w-4 h-4" /> Re-index complete
          </div>
        )}

        {/* Search box */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-tertiary" />
          {searching && (
            <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-tertiary animate-spin" />
          )}
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search memory…"
            className="pl-10 pr-10"
          />
        </div>

        {/* Main layout: left panel + editor */}
        <div className={`grid gap-4 ${showEditor ? 'grid-cols-[1fr_1.6fr]' : 'grid-cols-1'}`}>
          {/* Left: search results or file browser */}
          <div className="space-y-3 min-w-0">
            {isSearching ? (
              <Card>
                <CardContent className="p-0">
                  {searching && (
                    <div className="p-6 text-center text-text-tertiary text-sm">
                      <Loader2 className="w-4 h-4 animate-spin mx-auto mb-2" />
                      Searching…
                    </div>
                  )}
                  {!searching && searchData && (
                    <>
                      <div className="px-4 py-2.5 border-b border-border flex items-center justify-between">
                        <span className="text-xs text-text-tertiary">
                          {searchData.results.length} result{searchData.results.length !== 1 ? 's' : ''} for "{searchData.query}"
                        </span>
                        {!searchData.ok && (
                          <span className="text-xs text-accent-red flex items-center gap-1">
                            <AlertCircle className="w-3 h-3" /> {searchData.error}
                          </span>
                        )}
                      </div>
                      <div className="p-3 space-y-2">
                        {searchData.results.length === 0 ? (
                          <div className="py-6 text-center text-text-tertiary text-sm">No results</div>
                        ) : (
                          searchData.results.map((r, i) => (
                            <SearchResultCard
                              key={i}
                              result={r}
                              onOpen={(path) => setActiveFile(path)}
                            />
                          ))
                        )}
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
            ) : (
              /* File browser */
              <Card>
                <div className="px-4 py-2.5 border-b border-border flex items-center gap-2">
                  <FileText className="w-4 h-4 text-text-tertiary" />
                  <span className="text-sm font-medium text-text-primary">Files</span>
                  {filesLoading && <Loader2 className="w-3 h-3 animate-spin text-text-tertiary ml-auto" />}
                </div>
                <CardContent className="p-2">
                  {filesData?.files.map((file) => (
                    <FileRow
                      key={file.path}
                      file={file}
                      onOpen={(path) => setActiveFile(path)}
                    />
                  ))}
                  {!filesLoading && !filesData?.files.length && (
                    <div className="py-6 text-center text-text-tertiary text-sm">No files found</div>
                  )}
                </CardContent>
              </Card>
            )}
          </div>

          {/* Right: editor panel */}
          <AnimatePresence>
            {showEditor && activeFile && (
              <motion.div
                key={activeFile}
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                transition={{ duration: 0.2 }}
                className="border border-border rounded-lg overflow-hidden flex flex-col"
                style={{ height: 'calc(100vh - 280px)', minHeight: '400px' }}
              >
                <FileEditor path={activeFile} onClose={() => setActiveFile(null)} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Legend */}
        {!isSearching && (
          <div className="flex items-center gap-4 text-xs text-text-tertiary px-1">
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-accent-green inline-block" /> updated this week</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-accent-yellow inline-block" /> 1–3 weeks ago</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-accent-red inline-block" /> older than 3 weeks</span>
            <span className="flex items-center gap-1"><Edit3 className="w-3 h-3" /> click any file to edit</span>
          </div>
        )}
      </div>
    </PageContainer>
  )
}
