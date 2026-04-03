/**
 * Auto-expanding textarea hook.
 * Returns a callback ref that resizes the textarea on mount and on value change.
 */

import { useRef, useEffect, useCallback } from 'react'

export function useAutoResize(value: string) {
  const elRef = useRef<HTMLTextAreaElement | null>(null)

  const resize = useCallback(() => {
    const el = elRef.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${el.scrollHeight}px`
  }, [])

  // Callback ref: fires when the textarea mounts into the DOM
  const setRef = useCallback((node: HTMLTextAreaElement | null) => {
    elRef.current = node
    if (node) {
      // Use rAF to ensure the browser has laid out the element
      requestAnimationFrame(() => {
        node.style.height = '0px'
        node.style.height = `${node.scrollHeight}px`
      })
    }
  }, [])

  // Resize on value change (for typing)
  useEffect(() => { resize() }, [value, resize])

  return setRef
}
