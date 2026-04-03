// ErrorCard — reusable connection/error state card with optional retry button.
import { WifiOff, type LucideIcon } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'

interface ErrorCardProps {
  error: Error | { message: string }
  /** Optional retry handler — renders a Retry button when provided. */
  onRetry?: () => void
  /** Custom icon (defaults to WifiOff). */
  icon?: LucideIcon
  className?: string
}

/** Displays a centred error card with icon, message, and optional retry action. */
export function ErrorCard({ error, onRetry, icon: Icon = WifiOff, className }: ErrorCardProps) {
  return (
    <Card className={className}>
      <CardContent className="py-12 text-center">
        <div className="flex flex-col items-center gap-3">
          <Icon className="w-8 h-8 text-accent-red" />
          <p className="text-text-primary font-medium">Connection Error</p>
          <p className="text-text-secondary text-sm">{error.message}</p>
          {onRetry && (
            <Button variant="secondary" size="sm" onClick={onRetry}>
              Retry
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
