/**
 * Ollama library browser dialog.
 * Scrapes ollama.com/library via the PS backend. Lets users search for models
 * and click any variant/tag to initiate a pull.
 */

import { useState, useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Modal, Input, Button, Badge, EmptyState } from '@/components/ui'
import { Search, RefreshCw, AlertCircle, AlertTriangle, Download, Package } from 'lucide-react'
import { searchOllamaCatalog, type OllamaCatalogEntry } from '@/services/OllamaService'

type Props = {
  open: boolean
  onClose: () => void
  onPull: (modelId: string) => void
  pullingModel: string | null
}

export default function OllamaLibraryDialog({ open, onClose, onPull, pullingModel }: Props) {
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')

  // Debounce the search query by 400ms to avoid fetching on every keystroke
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 400)
    return () => clearTimeout(t)
  }, [query])

  const catalogQ = useQuery({
    queryKey: ['ollama-catalog', debounced],
    queryFn: () => searchOllamaCatalog(debounced),
    enabled: open,
    staleTime: 10 * 60 * 1000,
  })

  const results: OllamaCatalogEntry[] = catalogQ.data?.results ?? []

  const totalVariants = useMemo(
    () => results.reduce((sum, r) => sum + r.variants.length, 0),
    [results]
  )

  const handleVariantClick = (fullName: string) => {
    onPull(fullName)
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Browse Ollama Library"
      size="xl"
    >
      <div className="flex flex-col h-full overflow-hidden">
        {/* Search bar */}
        <div className="p-4 border-b border-border space-y-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-tertiary pointer-events-none" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search models (e.g. gemma, llama, qwen)..."
              className="pl-9"
              autoFocus
            />
          </div>
          <p className="text-xs text-text-tertiary">
            {catalogQ.isFetching ? (
              <>Searching ollama.com…</>
            ) : results.length > 0 ? (
              <>{results.length} model{results.length !== 1 ? 's' : ''} · {totalVariants} variant{totalVariants !== 1 ? 's' : ''}</>
            ) : (
              <>Scraped from ollama.com/library · results cached for 10 minutes</>
            )}
          </p>
        </div>

        {/* Results */}
        <div className="flex-1 overflow-y-auto p-4">
          {catalogQ.isLoading ? (
            <div className="flex items-center justify-center py-12">
              <RefreshCw className="w-5 h-5 text-text-tertiary animate-spin" />
            </div>
          ) : catalogQ.isError ? (
            <EmptyState
              icon={AlertCircle}
              message="Failed to fetch catalog"
              description="Check that ollama.com is reachable from the PS server."
            />
          ) : results.length === 0 ? (
            <EmptyState
              icon={Package}
              message="No models found"
              description={query ? `Nothing matched "${query}".` : 'Start typing to search the Ollama library.'}
            />
          ) : (
            <div className="space-y-3">
              {results.map((entry) => (
                <CatalogRow
                  key={entry.name}
                  entry={entry}
                  pullingModel={pullingModel}
                  onVariantClick={handleVariantClick}
                />
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-border flex justify-end">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  )
}

// ─── Catalog Row ──────────────────────────────────────────────────────────────

function CatalogRow({
  entry,
  pullingModel,
  onVariantClick,
}: {
  entry: OllamaCatalogEntry
  pullingModel: string | null
  onVariantClick: (fullName: string) => void
}) {
  return (
    <div className="p-3 rounded-lg border border-border bg-bg-tertiary">
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-text-primary">{entry.name}</p>
          {entry.description && (
            <p className="text-xs text-text-tertiary mt-0.5 line-clamp-2">{entry.description}</p>
          )}
          {entry.capabilities.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1.5">
              {entry.capabilities.map((cap) => (
                <Badge
                  key={cap}
                  variant={cap === 'tools' ? 'green' : cap === 'vision' ? 'purple' : 'default'}
                >
                  {cap}
                </Badge>
              ))}
            </div>
          )}
          {!entry.capabilities.includes('tools') && entry.capabilities.length > 0 && (
            <p className="flex items-center gap-1 text-[11px] text-accent-amber mt-1.5">
              <AlertTriangle className="w-3 h-3" />
              No tool support — may not work for OpenClaw agent tasks
            </p>
          )}
        </div>
        <Badge variant="default">{entry.variants.length} tags</Badge>
      </div>

      <div className="flex flex-wrap gap-1.5 mt-3">
        {entry.variants.map((v) => {
          const isPulling = pullingModel === v.fullName
          const isCloud = /-cloud$/i.test(v.tag)
          return (
            <button
              key={v.fullName}
              type="button"
              onClick={() => onVariantClick(v.fullName)}
              disabled={isPulling}
              className={`
                inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs
                border transition-colors
                ${isPulling
                  ? 'border-accent-cyan/30 bg-accent-cyan/10 text-accent-cyan cursor-wait'
                  : isCloud
                    ? 'border-accent-blue/30 bg-accent-blue/5 text-text-primary hover:bg-accent-blue/10'
                    : 'border-border bg-bg-secondary text-text-primary hover:bg-bg-hover hover:border-accent-cyan/30'
                }
              `}
              title={`Pull ${v.fullName}`}
            >
              <Download className="w-3 h-3" />
              <span className="font-medium">{v.tag}</span>
              {v.size && <span className="text-text-tertiary">· {v.size}</span>}
              {isCloud && <span className="text-accent-blue text-[10px] uppercase">cloud</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
