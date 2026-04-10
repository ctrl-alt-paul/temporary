import { type ReactNode, createContext, useContext, useState } from 'react'
import { motion } from 'framer-motion'
import { cn } from '@/lib/utils'

interface TabsContextValue {
  value: string
  onChange: (value: string) => void
  keepMounted: boolean
}

const TabsContext = createContext<TabsContextValue | null>(null)

interface TabsProps {
  defaultValue: string
  children: ReactNode
  className?: string
  onChange?: (value: string) => void
  /** When true, inactive TabsContent children stay mounted but hidden (display:none). */
  keepMounted?: boolean
}

export function Tabs({ defaultValue, children, className, onChange, keepMounted = false }: TabsProps) {
  const [value, setValue] = useState(defaultValue)

  const handleChange = (newValue: string) => {
    setValue(newValue)
    onChange?.(newValue)
  }

  return (
    <TabsContext.Provider value={{ value, onChange: handleChange, keepMounted }}>
      <div className={className}>{children}</div>
    </TabsContext.Provider>
  )
}

interface TabsListProps {
  children: ReactNode
  className?: string
}

export function TabsList({ children, className }: TabsListProps) {
  return (
    <div className={cn('flex gap-1 p-1 bg-bg-tertiary rounded-lg', className)}>
      {children}
    </div>
  )
}

interface TabsTriggerProps {
  value: string
  children: ReactNode
  className?: string
}

export function TabsTrigger({ value, children, className }: TabsTriggerProps) {
  const context = useContext(TabsContext)
  if (!context) throw new Error('TabsTrigger must be used within Tabs')

  const isActive = context.value === value

  return (
    <button
      onClick={() => context.onChange(value)}
      className={cn(
        'relative px-3 py-1.5 text-sm font-medium rounded-md transition-colors',
        isActive ? 'text-text-primary' : 'text-text-tertiary hover:text-text-secondary',
        className
      )}
    >
      {isActive && (
        <motion.div
          className="absolute inset-0 bg-bg-secondary rounded-md"
          layoutId="activeTab"
          transition={{ duration: 0.15 }}
        />
      )}
      <span className="relative z-10">{children}</span>
    </button>
  )
}

interface TabsContentProps {
  value: string
  children: ReactNode
  className?: string
}

export function TabsContent({ value, children, className }: TabsContentProps) {
  const context = useContext(TabsContext)
  if (!context) throw new Error('TabsContent must be used within Tabs')

  const isActive = context.value === value

  if (!isActive && !context.keepMounted) return null

  return (
    <motion.div
      initial={isActive ? { opacity: 0, y: 4 } : false}
      animate={isActive ? { opacity: 1, y: 0 } : false}
      transition={{ duration: 0.15 }}
      className={className}
      style={!isActive ? { display: 'none' } : undefined}
    >
      {children}
    </motion.div>
  )
}
