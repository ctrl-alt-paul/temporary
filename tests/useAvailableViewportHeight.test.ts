// Tests for useAvailableViewportHeight — measures chrome refs and computes
// remaining viewport pixels for the calendar grid (and other dynamic-fit surfaces).

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useRef } from 'react'
import { useAvailableViewportHeight } from '../src/hooks/useAvailableViewportHeight'

/**
 * Utility: stub getBoundingClientRect on an element to a fake bottom value.
 * jsdom doesn't lay things out, so we have to fake it.
 */
function stubBottom(el: HTMLElement, bottom: number): void {
  el.getBoundingClientRect = () => ({
    bottom,
    top: 0, left: 0, right: 0, width: 0, height: bottom,
    x: 0, y: 0, toJSON: () => ({}),
  } as DOMRect)
}

describe('useAvailableViewportHeight', () => {
  let originalInnerHeight: number

  beforeEach(() => {
    originalInnerHeight = window.innerHeight
    Object.defineProperty(window, 'innerHeight', { writable: true, configurable: true, value: 1080 })

    // ResizeObserver is not in jsdom — minimal stub.
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      } as unknown as typeof ResizeObserver
    }
  })

  afterEach(() => {
    Object.defineProperty(window, 'innerHeight', { writable: true, configurable: true, value: originalInnerHeight })
    vi.restoreAllMocks()
  })

  it('computes height as viewport minus chrome bottom minus buffer', () => {
    const { result } = renderHook(() => {
      const ref = useRef<HTMLDivElement>(null)
      // Mount a real div so the ref attaches; stub its bounding rect
      const div = document.createElement('div')
      stubBottom(div, 200)
      ;(ref as { current: HTMLDivElement }).current = div
      // Default buffer = 24
      return useAvailableViewportHeight([ref], 24)
    })
    // 1080 - 200 - 24 = 856
    expect(result.current).toBe(856)
  })

  it('floors at 120px when chrome dominates the viewport', () => {
    const { result } = renderHook(() => {
      const ref = useRef<HTMLDivElement>(null)
      const div = document.createElement('div')
      stubBottom(div, 1100) // chrome taller than viewport
      ;(ref as { current: HTMLDivElement }).current = div
      return useAvailableViewportHeight([ref], 24)
    })
    // 1080 - 1100 - 24 = -44 → floored to 120
    expect(result.current).toBe(120)
  })

  it('handles null refs without crashing', () => {
    const { result } = renderHook(() => {
      const ref = useRef<HTMLDivElement>(null)
      return useAvailableViewportHeight([ref], 0)
    })
    // No ref attached → maxBottom=0 → 1080-0-0 = 1080
    expect(result.current).toBe(1080)
  })

  it('uses the maximum bottom across multiple chrome refs', () => {
    const { result } = renderHook(() => {
      const refA = useRef<HTMLDivElement>(null)
      const refB = useRef<HTMLDivElement>(null)
      const a = document.createElement('div'); stubBottom(a, 100)
      const b = document.createElement('div'); stubBottom(b, 250)
      ;(refA as { current: HTMLDivElement }).current = a
      ;(refB as { current: HTMLDivElement }).current = b
      return useAvailableViewportHeight([refA, refB], 0)
    })
    // max(100, 250) = 250 → 1080 - 250 - 0 = 830
    expect(result.current).toBe(830)
  })

  it('respects custom buffer', () => {
    const { result } = renderHook(() => {
      const ref = useRef<HTMLDivElement>(null)
      const div = document.createElement('div'); stubBottom(div, 100)
      ;(ref as { current: HTMLDivElement }).current = div
      return useAvailableViewportHeight([ref], 80)
    })
    // 1080 - 100 - 80 = 900
    expect(result.current).toBe(900)
  })

  it('recomputes on window resize', () => {
    const { result } = renderHook(() => {
      const ref = useRef<HTMLDivElement>(null)
      const div = document.createElement('div'); stubBottom(div, 100)
      ;(ref as { current: HTMLDivElement }).current = div
      return useAvailableViewportHeight([ref], 0)
    })
    expect(result.current).toBe(980)

    act(() => {
      Object.defineProperty(window, 'innerHeight', { writable: true, configurable: true, value: 720 })
      window.dispatchEvent(new Event('resize'))
    })
    // 720 - 100 - 0 = 620
    expect(result.current).toBe(620)
  })
})
