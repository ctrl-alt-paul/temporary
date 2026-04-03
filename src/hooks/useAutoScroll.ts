// Shared auto-scroll hook with manual scroll detection.

import { useRef, useState, useCallback, useEffect } from 'react'

/**
 * Auto-scrolls a container to the bottom when `dep` changes,
 * unless the user has manually scrolled up (within 80px threshold).
 */
export function useAutoScroll(dep: unknown): {
  scrollRef: React.RefObject<HTMLDivElement>
  autoScroll: boolean
  handleScroll: () => void
} {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [autoScroll, setAutoScroll] = useState(true)

  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [dep, autoScroll])

  const handleScroll = useCallback(() => {
    if (!scrollRef.current) return
    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current
    setAutoScroll(scrollHeight - scrollTop - clientHeight < 80)
  }, [])

  return { scrollRef, autoScroll, handleScroll }
}
