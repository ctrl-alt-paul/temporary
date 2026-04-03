/**
 * @module FileRow
 * A single row in the memory file browser. Shows the file icon, path,
 * relative modification date colour-coded by staleness, and a hover chevron.
 */

import { FileText, ChevronRight } from 'lucide-react'
import { relativeDate, staleness } from '@/utils/memoryUtils'
import type { MemoryFile } from '@/services/MemoryService'

export interface FileRowProps {
  file: MemoryFile
  onOpen: (path: string) => void
}

export function FileRow({ file, onOpen }: FileRowProps) {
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
