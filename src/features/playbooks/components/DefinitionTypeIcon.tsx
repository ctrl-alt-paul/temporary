/**
 * Type-aware icon for OS definitions. Used by DefinitionCard and the
 * detail page header. Maps each definition_type to a Lucide icon.
 */
import { BookOpen, MessageSquare, ShieldCheck, Code2, Settings2 } from 'lucide-react'
import type { OsDefinitionType } from '@/services/OsDefinitionService'

interface DefinitionTypeIconProps {
  type: OsDefinitionType
  size?: number
  className?: string
}

const ICONS: Record<OsDefinitionType, typeof BookOpen> = {
  playbook: BookOpen,
  prompt: MessageSquare,
  validation: ShieldCheck,
  parser_contract: Code2,
  governance: Settings2,
}

export function DefinitionTypeIcon({ type, size = 16, className }: DefinitionTypeIconProps) {
  const Icon = ICONS[type] ?? BookOpen
  return <Icon size={size} className={className} aria-label={type} />
}
