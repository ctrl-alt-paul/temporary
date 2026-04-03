/**
 * @module SearchResultCard
 * Renders a single semantic-search result with a clickable card showing
 * the relative file path, relevance score badge, and a text snippet.
 */

import { motion } from 'framer-motion'
import { Badge } from '@/components/ui'
import { uriToRelPath } from '@/utils/memoryUtils'
import type { SearchResult } from '@/services/MemoryService'

export interface SearchResultCardProps {
  result: SearchResult
  onOpen: (path: string) => void
}

export function SearchResultCard({ result, onOpen }: SearchResultCardProps) {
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
