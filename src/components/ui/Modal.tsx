import { type ReactNode } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

interface ModalProps {
  open: boolean
  onClose: () => void
  title?: string
  children: ReactNode
  className?: string
}

export function Modal({ open, onClose, title, children, className }: ModalProps) {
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
          <div className="fixed inset-0 flex items-end sm:items-center justify-center z-50 pointer-events-none p-0 sm:p-4">
            <motion.div
              className={cn(
                'w-full max-w-lg bg-bg-secondary border border-border shadow-2xl pointer-events-auto',
                // Mobile: slide up from bottom, full width, rounded top only
                'rounded-t-xl sm:rounded-lg',
                // Constrain height so content can scroll
                'max-h-[95dvh] sm:max-h-[90dvh] flex flex-col',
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
              <div className="p-4 flex-1 min-h-0 flex flex-col overflow-hidden">{children}</div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  )
}
