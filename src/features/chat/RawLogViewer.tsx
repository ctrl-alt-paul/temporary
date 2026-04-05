import { useState, useEffect } from 'react'
import { useAutoScroll } from '@/hooks/useAutoScroll'

interface RawLogViewerProps {
  sessionId: string
  isLive?: boolean
}

export function RawLogViewer({ sessionId, isLive }: RawLogViewerProps) {
  const [lines, setLines] = useState<string[]>([])
  const [offset, setOffset] = useState(0)
  const [isComplete, setIsComplete] = useState(false)
  const { scrollRef, handleScroll } = useAutoScroll(lines.length)

  useEffect(() => {
    if (!isLive && isComplete) return
    let currentOffset = offset
    const poll = async () => {
      const res = await fetch(`/api/cli-watch/${sessionId}/log?offset=${currentOffset}`)
      if (!res.ok) return
      const data = await res.json()
      if (data.lines.length > 0) {
        setLines(prev => [...prev, ...data.lines])
        setOffset(data.offset)
        currentOffset = data.offset
      }
      setIsComplete(data.isComplete)
    }
    poll()
    const interval = isLive ? setInterval(poll, 2000) : undefined
    return () => { if (interval) clearInterval(interval) }
  }, [sessionId, isLive, isComplete])

  return (
    <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto p-3 font-mono text-xs text-text-secondary bg-bg-primary">
      <pre className="whitespace-pre-wrap break-all">
        {lines.join('\n') || (isLive ? 'Waiting for output...' : 'No output')}
      </pre>
    </div>
  )
}
