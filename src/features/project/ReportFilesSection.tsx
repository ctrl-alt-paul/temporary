// Report tab "Files" section — lists markdown files under the project's
// docs/reports, docs/qa, and docs/smoke-reports folders. Clicking a row
// expands inline to render the markdown via the canonical AssistantMarkdown.

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  listProjectDocsFolder,
  getProjectFileContent,
} from '@/services/ProjectService'
import type { ProjectDocEntry, DocsFolder } from '@/services/ProjectService'
import { formatDateTime } from '@/services/dateTimeFormat'
import { AssistantMarkdown } from '@/features/chat/AssistantMarkdown'
import { ListSkeleton } from '@/components/ui/ListSkeleton'
import { ErrorCard } from '@/components/ui/ErrorCard'

const SECTIONS: Array<{ folder: DocsFolder; title: string }> = [
  { folder: 'reports', title: 'Completion reports' },
  { folder: 'qa', title: 'QA rounds' },
  { folder: 'smoke-reports', title: 'Smoke-run reports' },
]

export function ReportFilesSection({ projectId }: { projectId: string }) {
  return (
    <div className="mt-6 space-y-4">
      {SECTIONS.map((s) => (
        <DocsFolderBlock
          key={s.folder}
          projectId={projectId}
          folder={s.folder}
          title={s.title}
        />
      ))}
    </div>
  )
}

interface DocsFolderBlockProps {
  projectId: string
  folder: DocsFolder
  title: string
}

function DocsFolderBlock({ projectId, folder, title }: DocsFolderBlockProps) {
  const q = useQuery({
    queryKey: ['project-docs-list', projectId, folder],
    queryFn: () => listProjectDocsFolder(projectId, folder),
    staleTime: 30_000,
  })

  if (q.isLoading) return <ListSkeleton rows={2} />
  if (q.isError) {
    return <ErrorCard error={q.error as Error} onRetry={() => q.refetch()} />
  }
  const files = q.data ?? []
  if (files.length === 0) return null

  return (
    <section>
      <h3 className="text-sm font-semibold text-text-secondary mb-2">{title}</h3>
      <ul className="space-y-1">
        {files.map((f) => (
          <FileRow key={f.path} projectId={projectId} entry={f} />
        ))}
      </ul>
    </section>
  )
}

function FileRow({
  projectId,
  entry,
}: {
  projectId: string
  entry: ProjectDocEntry
}) {
  const [expanded, setExpanded] = useState(false)
  const content = useQuery({
    queryKey: ['project-doc-content', projectId, entry.path],
    queryFn: () => getProjectFileContent(projectId, entry.path),
    enabled: expanded,
    staleTime: 60_000,
  })

  return (
    <li className="border border-border-subtle/40 rounded-md bg-bg-tertiary/40">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm text-text-primary hover:bg-bg-tertiary/60"
      >
        <ChevronDown
          className={`w-4 h-4 transition-transform ${
            expanded ? 'rotate-0' : '-rotate-90'
          }`}
        />
        <span className="flex-1 font-mono">{entry.name}</span>
        <span className="text-xs text-text-tertiary">
          {formatDateTime(entry.mtime)}
        </span>
      </button>
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="px-4 pb-3 pt-1 max-h-[600px] overflow-y-auto">
              {content.isLoading && <ListSkeleton rows={3} />}
              {content.isError && (
                <ErrorCard
                  error={content.error as Error}
                  onRetry={() => content.refetch()}
                />
              )}
              {content.data && content.data.binary && (
                <p className="text-xs text-text-tertiary italic">
                  Binary file — cannot render inline.
                </p>
              )}
              {content.data && !content.data.binary && content.data.content && (
                <AssistantMarkdown text={content.data.content} />
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  )
}
