/**
 * FileExplorerDialog — XL modal showing project file tree + file content viewer.
 * Left panel: collapsible tree. Right panel: file content with syntax highlighting.
 */
import { useState, useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getProjectFileTree, getProjectFileContent } from '@/services/ProjectService'
import type { FileTreeNode } from '@/services/ProjectService'
import { cn } from '@/lib/utils'
import {
  X, ChevronRight, ChevronDown, FileText, Folder, FolderOpen,
  FileCode, FileJson, Image, File, AlertCircle,
} from 'lucide-react'

// ─── File icon by extension ──────────────────────────────────────────

function getFileIcon(name: string) {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  const codeExts = ['js', 'ts', 'tsx', 'jsx', 'vue', 'svelte', 'py', 'rb', 'go', 'rs', 'java', 'c', 'cpp', 'h', 'css', 'scss', 'html', 'sh', 'bash']
  const jsonExts = ['json', 'yaml', 'yml', 'toml']
  const imgExts = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico']

  if (codeExts.includes(ext)) return <FileCode className="w-3.5 h-3.5 text-accent-cyan/70" />
  if (jsonExts.includes(ext)) return <FileJson className="w-3.5 h-3.5 text-accent-yellow/70" />
  if (imgExts.includes(ext)) return <Image className="w-3.5 h-3.5 text-accent-magenta/70" />
  if (ext === 'md') return <FileText className="w-3.5 h-3.5 text-accent-green/70" />
  return <File className="w-3.5 h-3.5 text-text-tertiary" />
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`
}

// ─── Language detection for syntax class ─────────────────────────────

function getLanguage(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  const map: Record<string, string> = {
    js: 'javascript', ts: 'typescript', tsx: 'typescript', jsx: 'javascript',
    py: 'python', rb: 'ruby', go: 'go', rs: 'rust',
    html: 'html', css: 'css', scss: 'scss',
    json: 'json', yaml: 'yaml', yml: 'yaml', toml: 'toml',
    md: 'markdown', sh: 'bash', bash: 'bash',
    sql: 'sql', xml: 'xml',
  }
  return map[ext] || 'text'
}

// ─── Tree Node ───────────────────────────────────────────────────────

function TreeNode({ node, depth, selectedPath, onSelect }: {
  node: FileTreeNode
  depth: number
  selectedPath: string | null
  onSelect: (path: string) => void
}) {
  const [expanded, setExpanded] = useState(depth < 2)

  if (node.type === 'file') {
    const isSelected = selectedPath === node.path
    return (
      <button
        onClick={() => onSelect(node.path)}
        className={cn(
          'flex items-center gap-1.5 w-full text-left py-1 px-1.5 rounded-md transition-colors text-[11px] group',
          isSelected
            ? 'bg-accent-cyan/15 text-accent-cyan'
            : 'text-text-secondary hover:bg-bg-tertiary hover:text-text-primary',
        )}
        style={{ paddingLeft: `${depth * 14 + 6}px` }}
      >
        {getFileIcon(node.name)}
        <span className="truncate flex-1">{node.name}</span>
        {node.size !== undefined && (
          <span className="text-[9px] text-text-tertiary/50 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
            {formatSize(node.size)}
          </span>
        )}
      </button>
    )
  }

  // Directory
  const hasChildren = (node.children?.length ?? 0) > 0
  return (
    <div>
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex items-center gap-1 w-full text-left py-1 px-1.5 rounded-md transition-colors text-[11px] text-text-primary hover:bg-bg-tertiary"
        style={{ paddingLeft: `${depth * 14 + 2}px` }}
      >
        {hasChildren ? (
          expanded ? <ChevronDown className="w-3 h-3 text-text-tertiary shrink-0" /> : <ChevronRight className="w-3 h-3 text-text-tertiary shrink-0" />
        ) : <span className="w-3" />}
        {expanded ? <FolderOpen className="w-3.5 h-3.5 text-accent-yellow/80 shrink-0" /> : <Folder className="w-3.5 h-3.5 text-accent-yellow/60 shrink-0" />}
        <span className="truncate font-medium">{node.name}</span>
        {hasChildren && (
          <span className="text-[9px] text-text-tertiary/40 ml-auto shrink-0">{node.children!.length}</span>
        )}
      </button>
      {expanded && node.children?.map(child => (
        <TreeNode key={child.path} node={child} depth={depth + 1} selectedPath={selectedPath} onSelect={onSelect} />
      ))}
    </div>
  )
}

// ─── File Content Viewer ─────────────────────────────────────────────

function FileContentViewer({ projectId, filePath }: { projectId: string; filePath: string }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['file-content', projectId, filePath],
    queryFn: () => getProjectFileContent(projectId, filePath),
    staleTime: 30_000,
  })

  const fileName = filePath.split('/').pop() ?? filePath
  const lang = getLanguage(fileName)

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

  return (
    <div className="h-full flex flex-col">
      {/* File header */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-border/50 bg-bg-tertiary/50 shrink-0">
        <div className="flex items-center gap-2">
          {getFileIcon(fileName)}
          <span className="text-xs text-text-primary font-mono">{filePath}</span>
        </div>
        <div className="flex items-center gap-3 text-[10px] text-text-tertiary">
          <span>{formatSize(data.size)}</span>
          <span className="uppercase font-mono">{lang}</span>
          {data.truncated && <span className="text-accent-yellow">truncated</span>}
        </div>
      </div>
      {/* Content */}
      <div className="flex-1 overflow-auto">
        {lang === 'markdown' ? (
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

// Basic markdown renderer for file viewer (no full markdown lib dependency)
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
    .replace(/^(?!<[hulo])/gm, '')
    .replace(/^(.+)$/gm, (line) => {
      if (line.startsWith('<')) return line
      return `<p>${line}</p>`
    })
}

// ─── Main Dialog ─────────────────────────────────────────────────────

export function FileExplorerDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const [selectedFile, setSelectedFile] = useState<string | null>(null)
  const backdropRef = useRef<HTMLDivElement>(null)

  const { data: tree, isLoading } = useQuery({
    queryKey: ['file-tree', projectId],
    queryFn: () => getProjectFileTree(projectId),
    staleTime: 10_000,
  })

  // Close on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  return (
    <div
      ref={backdropRef}
      onClick={(e) => e.target === backdropRef.current && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-6xl h-[80vh] bg-bg-primary rounded-xl border border-accent-cyan/30 shadow-[0_0_40px_rgba(0,255,255,0.1)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-bg-secondary/80">
          <div className="flex items-center gap-2">
            <Folder className="w-4 h-4 text-accent-cyan" />
            <h2 className="text-sm font-semibold text-text-primary">Project Files</h2>
          </div>
          <button onClick={onClose} className="p-1 rounded-md hover:bg-bg-tertiary transition-colors">
            <X className="w-4 h-4 text-text-tertiary" />
          </button>
        </div>

        {/* Body — split panels */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left: Tree */}
          <div className="w-64 border-r border-border/50 bg-bg-secondary/40 overflow-y-auto p-2 shrink-0">
            {isLoading ? (
              <div className="flex items-center justify-center h-32 text-text-tertiary text-xs animate-pulse">
                Loading tree...
              </div>
            ) : tree ? (
              <TreeNode node={tree} depth={0} selectedPath={selectedFile} onSelect={setSelectedFile} />
            ) : (
              <div className="flex items-center justify-center h-32 text-text-tertiary text-xs">
                No project directory found
              </div>
            )}
          </div>

          {/* Right: File content */}
          <div className="flex-1 overflow-hidden bg-bg-primary">
            {selectedFile ? (
              <FileContentViewer projectId={projectId} filePath={selectedFile} />
            ) : (
              <div className="flex items-center justify-center h-full text-text-tertiary">
                <div className="text-center">
                  <FileText className="w-8 h-8 mx-auto mb-2 opacity-30" />
                  <p className="text-xs">Select a file to view</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
