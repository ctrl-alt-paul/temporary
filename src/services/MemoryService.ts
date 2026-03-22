// Memory API service — wraps /api/memory/* backend routes

export interface MemoryStatus {
  ok: boolean
  indexPath: string | null
  indexSizeKb: string | null
  totalDocs: number | null
  totalVectors: number | null
  lastUpdated: string | null
  collections: string[]
  gpu: string | null
  cpuCores: string | null
  error?: string
}

export interface SearchResult {
  uri: string
  score: string | null
  snippet: string
}

export interface MemorySearchResponse {
  ok: boolean
  results: SearchResult[]
  query: string
  error?: string
}

export interface MemoryFile {
  path: string
  mtime: string | null
  size: number | null
}

export interface MemoryFilesResponse {
  ok: boolean
  files: MemoryFile[]
}

export interface MemoryFileContent {
  ok: boolean
  path: string
  content: string
  mtime: string
}

export async function fetchMemoryStatus(): Promise<MemoryStatus> {
  const res = await fetch('/api/memory/status')
  if (!res.ok) throw new Error('Failed to fetch memory status')
  return res.json()
}

export async function searchMemory(q: string): Promise<MemorySearchResponse> {
  const res = await fetch(`/api/memory/search?q=${encodeURIComponent(q)}`)
  if (!res.ok) throw new Error('Failed to search memory')
  return res.json()
}

export async function fetchMemoryFiles(): Promise<MemoryFilesResponse> {
  const res = await fetch('/api/memory/files')
  if (!res.ok) throw new Error('Failed to fetch memory files')
  return res.json()
}

export async function fetchMemoryFile(path: string): Promise<MemoryFileContent> {
  const res = await fetch(`/api/memory/file?path=${encodeURIComponent(path)}`)
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error((data as { error?: string }).error || 'Failed to read file')
  }
  return res.json()
}

export async function saveMemoryFile(path: string, content: string): Promise<void> {
  const res = await fetch(`/api/memory/file?path=${encodeURIComponent(path)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error((data as { error?: string }).error || 'Failed to save file')
  }
}

export async function reindexMemory(): Promise<void> {
  const res = await fetch('/api/memory/reindex', { method: 'POST' })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error((data as { error?: string }).error || 'Reindex failed')
  }
}
