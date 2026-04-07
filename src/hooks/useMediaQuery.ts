import { useState, useEffect } from 'react'

/**
 * Match a media query; updates when viewport crosses the breakpoint.
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === 'undefined') return false
    return window.matchMedia(query).matches
  })

  useEffect(() => {
    const mql = window.matchMedia(query)
    const handler = () => setMatches(mql.matches)
    handler()
    mql.addEventListener('change', handler)
    return () => mql.removeEventListener('change', handler)
  }, [query])

  return matches
}

/** True when viewport is at least desktop width (768px). */
export function useIsDesktop(): boolean {
  return useMediaQuery('(min-width: 768px)')
}

/** True when viewport is under the narrow-mobile threshold (500px). */
export function useIsNarrowMobile(): boolean {
  return useMediaQuery('(max-width: 499px)')
}

/** True when viewport is between narrow mobile and desktop (500px–767px). */
export function useIsWideMobile(): boolean {
  return useMediaQuery('(min-width: 500px) and (max-width: 767px)')
}

export type ViewportClass = 'narrow-mobile' | 'wide-mobile' | 'desktop'

/** Shared PS viewport classes: narrow mobile, wide mobile, desktop. */
export function useViewportClass(): ViewportClass {
  const isDesktop = useIsDesktop()
  const isWideMobile = useIsWideMobile()

  if (isDesktop) return 'desktop'
  if (isWideMobile) return 'wide-mobile'
  return 'narrow-mobile'
}
