import { motion, AnimatePresence } from 'framer-motion'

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
]

interface ColourLegendProps {
  open: boolean
}

export function ColourLegend({ open }: ColourLegendProps) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.15 }}
          className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3 bg-bg-secondary border border-border-subtle rounded-xl mb-4"
        >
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
        </motion.div>
      )}
    </AnimatePresence>
  )
}
