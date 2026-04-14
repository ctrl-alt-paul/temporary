import { type ReactNode, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useViewportClass } from '@/hooks/useMediaQuery'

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
  useEffect(() => {
    if (!open) return
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [open, onClose])

  const viewportClass = useViewportClass()
  const isDesktop = viewportClass === 'desktop'
  const isNarrowMobile = viewportClass === 'narrow-mobile'
  const isLarge = size === 'xl' || size === 'fullscreen'
  const mobileFullscreen = isNarrowMobile && size !== 'sm'

  if (typeof document === 'undefined') return null

  return createPortal(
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
            'fixed inset-0 flex z-50 pointer-events-none',
            isDesktop ? 'justify-center items-center p-4' : 'justify-center items-end p-0'
          )}>
            <motion.div
              className={cn(
                'w-full bg-bg-secondary border border-border shadow-2xl pointer-events-auto flex flex-col',
                mobileFullscreen ? 'h-[100dvh] max-w-none rounded-none border-x-0 border-b-0' : sizeClasses[size],
                !mobileFullscreen && 'rounded-t-xl sm:rounded-lg',
                !isLarge && !mobileFullscreen && 'max-h-[95dvh] sm:max-h-[90dvh]',
                className
              )}
              initial={{ opacity: 0, y: isDesktop ? 20 : 40 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: isDesktop ? 20 : 40 }}
              transition={{ duration: 0.15 }}
            >
              {title && (
                <div className="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
                  <h2 className="text-lg font-medium text-text-primary">{title}</h2>
                  <button
                    onClick={onClose}
                    className="min-h-[44px] min-w-[44px] p-1 rounded-md text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors flex items-center justify-center"
                  >
                    <X size={20} />
                  </button>
                </div>
              )}
              <div className={cn(
                'p-4 flex-1 min-h-0 flex flex-col',
                isLarge || mobileFullscreen ? 'overflow-auto' : 'overflow-hidden',
              )}>{children}</div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  )
}
