import { type ReactNode, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Size presets for the Modal component. */
type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | 'fullscreen'

const sizeClasses: Record<ModalSize, string> = {
  sm: 'max-w-sm',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-6xl w-full h-[90dvh]',
  fullscreen: 'max-w-none w-full h-[100dvh] sm:h-[95dvh]',
}

interface ModalProps {
  open: boolean
  onClose: () => void
  title?: string
  /** Size variant — defaults to 'md'. */
  size?: ModalSize
  children: ReactNode
  className?: string
}

export function Modal({ open, onClose, title, size = 'md', children, className }: ModalProps) {
  // Close on Escape key
  useEffect(() => {
    if (!open) return
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [open, onClose])

  const isLarge = size === 'xl' || size === 'fullscreen'

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <div className={cn(
            'fixed inset-0 flex justify-center z-50 pointer-events-none p-0 sm:p-4',
            size === 'fullscreen' ? 'items-stretch sm:items-center' : 'items-end sm:items-center',
          )}>
            <motion.div
              className={cn(
                'w-full bg-bg-secondary border border-border shadow-2xl pointer-events-auto',
                sizeClasses[size],
                // Mobile: slide up from bottom, full width, rounded top only
                'rounded-t-xl sm:rounded-lg',
                // Constrain height so content can scroll
                !isLarge && 'max-h-[95dvh] sm:max-h-[90dvh]',
                'flex flex-col',
                className
              )}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              transition={{ duration: 0.15 }}
            >
              {title && (
                <div className="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
                  <h2 className="text-lg font-medium text-text-primary">{title}</h2>
                  <button
                    onClick={onClose}
                    className="p-1 rounded-md text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors"
                  >
                    <X size={20} />
                  </button>
                </div>
              )}
              <div className={cn(
                'p-4 flex-1 min-h-0 flex flex-col',
                isLarge ? 'overflow-auto' : 'overflow-hidden',
              )}>{children}</div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  )
}
