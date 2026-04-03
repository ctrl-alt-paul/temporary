import { type HTMLAttributes, forwardRef } from 'react'
import { motion, type HTMLMotionProps } from 'framer-motion'
import { cn } from '@/lib/utils'
import { tokens } from '@/theme/tokens'

/** Accent border colour for status indication on cards */
export type CardAccent = 'cyan' | 'green' | 'amber' | 'red' | 'purple' | 'magenta' | 'blue' | 'none'

const accentClasses: Record<CardAccent, string> = {
  cyan: 'border-l-[3px] border-l-accent-cyan',
  green: 'border-l-[3px] border-l-accent-green',
  amber: 'border-l-[3px] border-l-accent-amber',
  red: 'border-l-[3px] border-l-accent-red',
  purple: 'border-l-[3px] border-l-accent-purple',
  magenta: 'border-l-[3px] border-l-accent-magenta',
  blue: 'border-l-[3px] border-l-accent-blue',
  none: '',
}

const glowClasses: Record<CardAccent, string> = {
  cyan: 'shadow-glow-cyan',
  green: 'shadow-glow-green',
  amber: 'shadow-glow-amber',
  red: 'shadow-glow-red',
  purple: 'shadow-glow-purple',
  magenta: 'shadow-glow-magenta',
  blue: 'shadow-glow-cyan', // fallback; no glow-blue defined — uses cyan
  none: '',
}

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  hoverable?: boolean
  glass?: boolean
  /** Left border accent colour for status indication */
  accent?: CardAccent
  /** Add neon glow effect (uses accent colour) */
  glow?: boolean
  /** Pulsing glow animation (for items needing attention) */
  glowPulse?: boolean
}

export const Card = forwardRef<HTMLDivElement, CardProps>(
  ({ className, children, hoverable = false, glass = false, accent = 'none', glow = false, glowPulse = false, ...props }, ref) => {
    return (
      <motion.div
        ref={ref}
        className={cn(
          'rounded-lg border border-border',
          glass ? 'bg-bg-glass backdrop-blur-glass' : 'bg-bg-secondary',
          hoverable && 'cursor-pointer',
          accentClasses[accent],
          glow && glowClasses[accent],
          glowPulse && 'animate-glow-pulse',
          className
        )}
        {...(hoverable && {
          whileHover: { scale: 1.02, y: -2 },
          whileTap: { scale: 0.98 },
          transition: { duration: 0.15 },
        })}
        style={{
          boxShadow: glow ? undefined : tokens.shadow.card,
          ...(hoverable && !glow && {
            boxShadow: tokens.shadow.cardHover,
          }),
        }}
        {...(props as HTMLMotionProps<'div'>)}
      >
        {children}
      </motion.div>
    )
  }
)

Card.displayName = 'Card'

export const CardHeader = ({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) => (
  <div className={cn('px-4 py-3 border-b border-border', className)} {...props}>
    {children}
  </div>
)

export const CardContent = ({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) => (
  <div className={cn('p-4', className)} {...props}>
    {children}
  </div>
)

export const CardTitle = ({ className, children, ...props }: HTMLAttributes<HTMLHeadingElement>) => (
  <h3 className={cn('text-sm font-medium text-text-primary', className)} {...props}>
    {children}
  </h3>
)

export const CardDescription = ({ className, children, ...props }: HTMLAttributes<HTMLParagraphElement>) => (
  <p className={cn('text-xs text-text-tertiary', className)} {...props}>
    {children}
  </p>
)

