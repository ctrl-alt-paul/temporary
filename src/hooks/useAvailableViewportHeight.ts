// Computes the pixels remaining below a measured chrome offset.
// Used by calendar views to size scrollable grids that should fill the viewport
// without overflowing — replaces hardcoded `calc(100vh - 320px)` patterns.

import { useEffect, useState, RefObject } from 'react'

/**
 * Returns the pixel height available between the bottom of the chrome (header,
 * stats strip, etc.) and the bottom of the viewport, minus an optional buffer.
 *
 * Pass refs to one or more elements above the target. Their bottoms are summed
 * (max of all bottoms — handles wrapping/stacked chrome) and subtracted from
 * window.innerHeight. ResizeObserver + window resize keep it live.
 *
 * @param chromeRefs Refs to the elements that consume vertical space above the target
 * @param bufferPx Extra pixels to subtract (margin, safety). Default 24.
 * @returns Available height in pixels, or null until first measurement.
 */
export function useAvailableViewportHeight(
  chromeRefs: ReadonlyArray<RefObject<HTMLElement>>,
  bufferPx: number = 24,
): number | null {
  const [height, setHeight] = useState<number | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return

    const measure = () => {
      let maxBottom = 0
      for (const ref of chromeRefs) {
        const el = ref.current
        if (!el) continue
        const rect = el.getBoundingClientRect()
        if (rect.bottom > maxBottom) maxBottom = rect.bottom
      }
      const available = window.innerHeight - maxBottom - bufferPx
      setHeight(Math.max(120, available)) // floor at 120px so grid never collapses
    }

    measure()

    const observers: ResizeObserver[] = []
    for (const ref of chromeRefs) {
      const el = ref.current
      if (!el) continue
      const ro = new ResizeObserver(measure)
      ro.observe(el)
      observers.push(ro)
    }

    window.addEventListener('resize', measure)
    return () => {
      for (const ro of observers) ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [chromeRefs, bufferPx])

  return height
}
