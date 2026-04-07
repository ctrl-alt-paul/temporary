import { type ReactNode } from 'react'
import { motion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { useViewportClass } from '@/hooks/useMediaQuery'

interface PageContainerProps {
  children: ReactNode
  className?: string
}

export function PageContainer({ children, className }: PageContainerProps) {
  const viewportClass = useViewportClass()
  const paddingClass = viewportClass === 'desktop' ? 'p-6' : viewportClass === 'wide-mobile' ? 'p-4' : 'p-3'

  return (
    <motion.div
      className={cn('flex-1 overflow-auto', paddingClass, className)}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.15 }}
    >
      {children}
    </motion.div>
  )
}

interface PageHeaderProps {
  title: string
  description?: string
  actions?: ReactNode
}

export function PageHeader({ title, description, actions }: PageHeaderProps) {
  const viewportClass = useViewportClass()
  const isDesktop = viewportClass === 'desktop'

  return (
    <div className={cn('mb-6', isDesktop ? 'flex items-start justify-between gap-4' : 'space-y-3')}>
      <div className="min-w-0">
        <h1 className={cn('font-semibold text-text-primary', isDesktop ? 'text-2xl' : 'text-xl')}>
          {title}
        </h1>
        {description && <p className="mt-1 text-sm text-text-secondary">{description}</p>}
      </div>
      {actions && (
        <div className={cn('flex gap-2', isDesktop ? 'items-center' : 'flex-wrap items-stretch')}>
          {actions}
        </div>
      )}
    </div>
  )
}
