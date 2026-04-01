import { cn } from '@/lib/utils'

interface MiniProviderCardProps {
  title: string
  accentClass: string
  glowColor: string
  children: React.ReactNode
}

export function MiniProviderCard({ title, accentClass, glowColor, children }: MiniProviderCardProps) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-border/70 bg-bg-secondary/85">
      {/* Accent gradient bar */}
      <div className={cn('h-[3px] bg-gradient-to-r', accentClass)} />
      {/* Subtle glow */}
      <div
        className="absolute -right-8 -top-8 h-20 w-20 rounded-full blur-2xl opacity-15"
        style={{ backgroundColor: glowColor }}
      />
      <div className="relative px-3 py-2.5">
        <div className="text-[11px] font-bold text-text-secondary uppercase tracking-wide mb-2">
          {title}
        </div>
        {children}
      </div>
    </div>
  )
}
