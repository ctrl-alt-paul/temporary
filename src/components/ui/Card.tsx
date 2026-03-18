import { type HTMLAttributes, forwardRef } from 'react'
import { motion, type HTMLMotionProps } from 'framer-motion'
import { cn } from '@/lib/utils'

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  hoverable?: boolean
  glass?: boolean
}

export const Card = forwardRef<HTMLDivElement, CardProps>(
  ({ className, children, hoverable = false, glass = false, ...props }, ref) => {
    return (
      <motion.div
        ref={ref}
        className={cn(
          'rounded-lg border border-border',
          glass ? 'bg-bg-glass backdrop-blur-glass' : 'bg-bg-secondary',
          hoverable && 'cursor-pointer',
          className
        )}
        {...(hoverable && {
          whileHover: { scale: 1.02, y: -2 },
          whileTap: { scale: 0.98 },
          transition: { duration: 0.15 },
        })}
        style={{
          boxShadow: '0 4px 24px rgba(0, 0, 0, 0.2)',
          ...(hoverable && {
            boxShadow: '0 8px 32px rgba(0, 0, 0, 0.3)',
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
