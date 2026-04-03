/**
 * Completion ring — SVG circle showing overall canvas progress as a percentage.
 */

interface CompletionRingProps {
  pct: number
}

export function CompletionRing({ pct }: CompletionRingProps) {
  const r = 14
  const circumference = 2 * Math.PI * r
  const offset = circumference - (pct / 100) * circumference
  return (
    <div className="relative w-9 h-9 shrink-0">
      <svg className="w-9 h-9 -rotate-90" viewBox="0 0 36 36">
        <circle cx="18" cy="18" r={r} fill="none" stroke="currentColor" strokeWidth="3" className="text-bg-active" />
        <circle
          cx="18" cy="18" r={r} fill="none"
          stroke="currentColor" strokeWidth="3"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className="text-accent-cyan transition-all duration-500"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[9px] font-bold text-accent-cyan">
        {pct}%
      </span>
    </div>
  )
}
