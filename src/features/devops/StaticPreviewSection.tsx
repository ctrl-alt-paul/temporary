/**
 * StaticPreviewSection — file tree preview section for static projects.
 * @module components/devops/StaticPreviewSection
 */
import { useQuery } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { fetchFileTree } from '@/features/devops/DevOpsService'

/** Renders preview links for HTML files found in a project's root. */
export function StaticPreviewSection({ projectId }: { projectId: string }) {
  const { data: tree } = useQuery({
    queryKey: ['file-tree-preview', projectId],
    queryFn: () => fetchFileTree(projectId),
    staleTime: 30_000,
  })

  const htmlFiles: { name: string; path: string }[] = []
  if (tree?.children) {
    for (const child of tree.children) {
      if (child.type === 'file' && (child.name.endsWith('.html') || child.name.endsWith('.htm'))) {
        htmlFiles.push({ name: child.name, path: child.path })
      }
    }
  }

  if (htmlFiles.length === 0) return null

  return (
    <div className="flex items-center gap-2 pt-1 border-t border-border">
      <span className="text-xs text-text-tertiary">Preview:</span>
      {htmlFiles.map(f => (
        <a
          key={f.path}
          href={`/preview/${projectId}/${f.path}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-accent-cyan/10 text-accent-cyan hover:bg-accent-cyan/20 ring-1 ring-accent-cyan/20 transition-all"
        >
          <ExternalLink className="w-3 h-3" />
          {f.name}
        </a>
      ))}
    </div>
  )
}
