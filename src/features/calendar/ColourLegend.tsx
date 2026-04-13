import { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useMediaQuery } from '@/hooks/useMediaQuery'

const statusItems = [
  { label: 'Scheduled', colour: 'bg-accent-cyan' },
  { label: 'Running', colour: 'bg-accent-amber' },
  { label: 'Completed', colour: 'bg-accent-green' },
  { label: 'Failed', colour: 'bg-accent-red' },
  { label: 'Paused', colour: 'bg-accent-amber/60' },
  { label: 'Cancelled', colour: 'bg-text-tertiary' },
]

const typeItems = [
  { label: 'Task', colour: 'bg-accent-cyan' },
  { label: 'Scan', colour: 'bg-accent-purple' },
  { label: 'General', colour: 'bg-accent-blue' },
  { label: 'System', colour: 'bg-accent-orange' },
]

interface ColourLegendProps {
  open: boolean
}

export function ColourLegend({ open }: ColourLegendProps) {
  const isMobile = useMediaQuery('(max-width: 499px)')
  const [hintVisible, setHintVisible] = useState(false)

  // Show first-time hint badge
  useEffect(() => {
    if (localStorage.getItem('calendar-legend-seen')) return
    setHintVisible(true)
  }, [])

  // Mark as seen when opened
  useEffect(() => {
    if (open && hintVisible) {
      localStorage.setItem('calendar-legend-seen', '1')
      setHintVisible(false)
    }
  }, [open, hintVisible])

  const content = (
    <>
      <span className="text-[10px] font-semibold uppercase tracking-wider text-text-tertiary mr-1">Status</span>
      {statusItems.map((item) => (
        <div key={item.label} className="flex items-center gap-1.5 text-[11px] text-text-tertiary">
          <span className={`w-2 h-2 rounded-full ${item.colour}`} />
          {item.label}
        </div>
      ))}
      <span className="w-px h-4 bg-border mx-1" />
      <span className="text-[10px] font-semibold uppercase tracking-wider text-text-tertiary mr-1">Type</span>
      {typeItems.map((item) => (
        <div key={item.label} className="flex items-center gap-1.5 text-[11px] text-text-tertiary">
          <span className={`w-2 h-2 rounded-full ${item.colour}`} />
          {item.label}
        </div>
      ))}
    </>
  )

  return (
    <>
      {/* First-time hint badge — rendered outside AnimatePresence so it shows when legend is closed */}
      <AnimatePresence>
        {hintVisible && !open && (
          <motion.span
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            className="fixed top-[52px] right-[120px] z-30 w-4 h-4 rounded-full bg-accent-cyan text-[10px] font-bold text-bg-primary flex items-center justify-center shadow-[0_0_8px_rgba(34,211,238,0.4)] pointer-events-none"
          >
            ?
          </motion.span>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {open && (
          isMobile ? (
            <>
              {/* Mobile backdrop */}
              <motion.div
                className="fixed inset-0 bg-black/30 z-40"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              />
              {/* Mobile bottom-sheet */}
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', damping: 30, stiffness: 300 }}
                className="fixed bottom-0 left-0 right-0 z-50 bg-bg-secondary border-t border-border rounded-t-2xl p-4 pb-6"
              >
                <div className="w-10 h-1 rounded-full bg-border mx-auto mb-4" />
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  {content}
                </div>
              </motion.div>
            </>
          ) : (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.15 }}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3 bg-bg-secondary border border-border-subtle rounded-xl mb-4"
            >
              {content}
            </motion.div>
          )
        )}
      </AnimatePresence>
    </>
  )
}
