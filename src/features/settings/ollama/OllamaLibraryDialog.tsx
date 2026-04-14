/**
 * Ollama library browser dialog.
 * Scrapes ollama.com/library via the PS backend. Lets users search for models
 * and click any variant/tag to initiate a pull.
 */

import { useState, useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Modal, Input, Button, Badge, EmptyState } from '@/components/ui'
import { Search, RefreshCw, AlertCircle, AlertTriangle, Download, Package, Filter } from 'lucide-react'
import { searchOllamaCatalog, type OllamaCatalogEntry, type OllamaCatalogVariant } from '@/services/OllamaService'
import { tagToChips, explainTag, type TagChip } from './tagInfo'

/** Parse a size string like "3.3 GB" or "815MB" into bytes. */
function sizeToBytes(size: string | null): number | null {
  if (!size) return null
  const m = size.match(/([\d.]+)\s*([GM]B)/i)
  if (!m) return null
  const n = parseFloat(m[1])
  return m[2].toUpperCase() === 'GB' ? n * 1e9 : n * 1e6
}

const SIZE_PRESETS = [
  { label: 'Any', max: Infinity },
  { label: '≤ 5 GB', max: 5e9 },
  { label: '≤ 10 GB', max: 10e9 },
  { label: '≤ 15 GB', max: 15e9 },
  { label: '≤ 20 GB', max: 20e9 },
  { label: '≤ 25 GB', max: 25e9 },
  { label: '≤ 40 GB', max: 40e9 },
] as const

const CAPABILITY_FILTERS = ['tools', 'vision', 'thinking', 'embedding'] as const
type Capability = typeof CAPABILITY_FILTERS[number]

/** Apply variant-level filters (type, size cap, recommended-only). */
function variantPasses(
  v: OllamaCatalogVariant,
  opts: { typeFilter: 'all' | 'local' | 'cloud'; maxBytes: number; recommendedOnly: boolean }
): boolean {
  const isCloud = /-cloud$/i.test(v.tag)
  if (opts.typeFilter === 'local' && isCloud) return false
  if (opts.typeFilter === 'cloud' && !isCloud) return false

  if (opts.maxBytes !== Infinity) {
    const bytes = sizeToBytes(v.size)
    // If size is unknown, keep the variant rather than hide it
    if (bytes != null && bytes > opts.maxBytes) return false
  }

  if (opts.recommendedOnly) {
    const chips = tagToChips(v.tag)
    if (!chips.some((c) => c.recommended)) return false
  }

  return true
}

/** Colour-coded pill for a tag attribute (size, quantization, etc.). */
function ChipPill({ chip }: { chip: TagChip }) {
  const toneClass = {
    blue:   'bg-accent-blue/10 text-accent-blue border-accent-blue/20',
    green:  'bg-accent-green/10 text-accent-green border-accent-green/25',
    amber:  'bg-accent-amber/10 text-accent-amber border-accent-amber/25',
    red:    'bg-accent-red/10 text-accent-red border-accent-red/25',
    purple: 'bg-accent-purple/10 text-accent-purple border-accent-purple/25',
    cyan:   'bg-accent-cyan/10 text-accent-cyan border-accent-cyan/25',
    gray:   'bg-bg-tertiary text-text-secondary border-border',
  }[chip.tone]
  return (
    <span
      title={chip.tooltip}
      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium border ${toneClass}`}
    >
      {chip.label}
    </span>
  )
}

type Props = {
  open: boolean
  onClose: () => void
  onPull: (modelId: string) => void
  pullingModel: string | null
}

export default function OllamaLibraryDialog({ open, onClose, onPull, pullingModel }: Props) {
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')

  // Filters
  const [selectedCaps, setSelectedCaps] = useState<Set<Capability>>(new Set())
  const [typeFilter, setTypeFilter] = useState<'all' | 'local' | 'cloud'>('all')
  const [sizePreset, setSizePreset] = useState<number>(0) // index into SIZE_PRESETS
  const [recommendedOnly, setRecommendedOnly] = useState(false)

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

  const rawResults: OllamaCatalogEntry[] = catalogQ.data?.results ?? []

  // Apply filters: capability filters are model-level; size/type/recommended
  // are variant-level. Variants that fail filters are removed; models with
  // no surviving variants are hidden entirely.
  const results = useMemo(() => {
    const maxBytes = SIZE_PRESETS[sizePreset].max
    return rawResults
      .filter((entry) => {
        if (selectedCaps.size === 0) return true
        return Array.from(selectedCaps).every((c) => entry.capabilities.includes(c))
      })
      .map((entry) => ({
        ...entry,
        variants: entry.variants.filter((v) => variantPasses(v, { typeFilter, maxBytes, recommendedOnly })),
      }))
      .filter((entry) => entry.variants.length > 0)
  }, [rawResults, selectedCaps, typeFilter, sizePreset, recommendedOnly])

  const totalVariants = useMemo(
    () => results.reduce((sum, r) => sum + r.variants.length, 0),
    [results]
  )

  const filtersActive = selectedCaps.size > 0 || typeFilter !== 'all' || sizePreset !== 0 || recommendedOnly

  const toggleCap = (cap: Capability) => {
    setSelectedCaps((prev) => {
      const next = new Set(prev)
      if (next.has(cap)) next.delete(cap)
      else next.add(cap)
      return next
    })
  }

  const clearFilters = () => {
    setSelectedCaps(new Set())
    setTypeFilter('all')
    setSizePreset(0)
    setRecommendedOnly(false)
  }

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

          {/* Filter bar */}
          <div className="flex items-center gap-2 flex-wrap pt-1">
            <Filter className="w-3.5 h-3.5 text-text-tertiary" />

            {/* Capabilities */}
            {CAPABILITY_FILTERS.map((cap) => {
              const active = selectedCaps.has(cap)
              return (
                <button
                  key={cap}
                  type="button"
                  onClick={() => toggleCap(cap)}
                  className={`px-2 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
                    active
                      ? 'bg-accent-green/15 text-accent-green border-accent-green/40'
                      : 'bg-bg-tertiary text-text-secondary border-border hover:border-accent-green/30'
                  }`}
                >
                  {cap}
                </button>
              )
            })}

            <span className="w-px h-4 bg-border mx-1" />

            {/* Type: all / local / cloud */}
            {(['all', 'local', 'cloud'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-2 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
                  typeFilter === t
                    ? 'bg-accent-blue/15 text-accent-blue border-accent-blue/40'
                    : 'bg-bg-tertiary text-text-secondary border-border hover:border-accent-blue/30'
                }`}
              >
                {t}
              </button>
            ))}

            <span className="w-px h-4 bg-border mx-1" />

            {/* Size preset */}
            {SIZE_PRESETS.map((p, i) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setSizePreset(i)}
                className={`px-2 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
                  sizePreset === i
                    ? 'bg-accent-purple/15 text-accent-purple border-accent-purple/40'
                    : 'bg-bg-tertiary text-text-secondary border-border hover:border-accent-purple/30'
                }`}
              >
                {p.label}
              </button>
            ))}

            <span className="w-px h-4 bg-border mx-1" />

            {/* Recommended only */}
            <button
              type="button"
              onClick={() => setRecommendedOnly((v) => !v)}
              className={`px-2 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
                recommendedOnly
                  ? 'bg-accent-green/15 text-accent-green border-accent-green/40'
                  : 'bg-bg-tertiary text-text-secondary border-border hover:border-accent-green/30'
              }`}
              title="Show only recommended quantizations (balanced, high-quality, QAT)"
            >
              ★ Recommended only
            </button>

            {filtersActive && (
              <button
                type="button"
                onClick={clearFilters}
                className="px-2 py-0.5 rounded-full text-[11px] font-medium text-accent-red hover:underline"
              >
                Clear
              </button>
            )}
          </div>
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
              message="No models match"
              description={
                filtersActive
                  ? 'Try clearing filters or broadening the search.'
                  : query
                    ? `Nothing matched "${query}".`
                    : 'Start typing to search the Ollama library.'
              }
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

      <div className="flex flex-col gap-1 mt-3">
        {entry.variants.map((v) => {
          const isPulling = pullingModel === v.fullName
          const isCloud = /-cloud$/i.test(v.tag)
          const chips = tagToChips(v.tag)
          const isRecommended = chips.some((c) => c.recommended)
          return (
            <button
              key={v.fullName}
              type="button"
              onClick={() => onVariantClick(v.fullName)}
              disabled={isPulling}
              className={`
                w-full flex items-center justify-between gap-3 px-3 py-2 rounded-md
                border transition-colors text-left
                ${isPulling
                  ? 'border-accent-cyan/30 bg-accent-cyan/10 cursor-wait'
                  : isRecommended
                    ? 'border-accent-green/40 bg-accent-green/5 hover:bg-accent-green/10'
                    : isCloud
                      ? 'border-accent-blue/30 bg-accent-blue/5 hover:bg-accent-blue/10'
                      : 'border-border bg-bg-secondary hover:bg-bg-hover hover:border-accent-cyan/30'
                }
              `}
              title={explainTag(v.tag)}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <Download className="w-3.5 h-3.5 flex-shrink-0 text-text-tertiary" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium text-text-primary">{v.tag}</span>
                    {isRecommended && (
                      <span className="text-[10px] uppercase tracking-wide font-semibold text-accent-green">
                        ★ Recommended
                      </span>
                    )}
                  </div>
                  {chips.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {chips.map((chip, i) => (
                        <ChipPill key={i} chip={chip} />
                      ))}
                    </div>
                  )}
                </div>
              </div>
              {v.size && (
                <span className="text-xs text-text-tertiary flex-shrink-0 font-medium">{v.size}</span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
