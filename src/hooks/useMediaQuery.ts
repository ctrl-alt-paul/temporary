import { useState, useEffect } from 'react'

/**
 * Match a media query; updates when viewport crosses the breakpoint.
 * Use (min-width: 768px) for Tailwind md so isDesktop is true on desktop.
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === 'undefined') return false
    return window.matchMedia(query).matches
  })

  useEffect(() => {
    const mql = window.matchMedia(query)
    const handler = () => setMatches(mql.matches)
    mql.addEventListener('change', handler)
    return () => mql.removeEventListener('change', handler)
  }, [query])

  return matches
}

/** True when viewport is at least Tailwind md (768px). Use for desktop layout. */
export function useIsDesktop(): boolean {
  return useMediaQuery('(min-width: 768px)')
}
