import { useState, useEffect, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Search, FileText, CheckCircle, Loader2, AlertCircle, Edit3,
} from 'lucide-react'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, Input, EmptyState } from '@/components/ui'
import {
  fetchMemoryStatus,
  searchMemory,
  fetchMemoryFiles,
  reindexMemory,
} from '@/services/MemoryService'
import { HealthBar } from '@/components/memory/HealthBar'
import { SearchResultCard } from '@/components/memory/SearchResultCard'
import { FileRow } from '@/components/memory/FileRow'
import { FileEditor } from '@/components/memory/FileEditor'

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
                          <EmptyState message="No results" />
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
                    <EmptyState message="No files found" />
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
