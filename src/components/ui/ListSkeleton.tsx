// ListSkeleton — reusable skeleton list with configurable row count and avatar.
import { Skeleton } from '@/components/ui/Skeleton'
import { cn } from '@/lib/utils'

interface ListSkeletonProps {
  /** Number of skeleton rows to render (default 5). */
  rows?: number
  /** Show a circular avatar skeleton per row. */
  showAvatar?: boolean
  className?: string
}

/** Renders a loading skeleton list using the shared Skeleton primitive. */
export function ListSkeleton({ rows = 5, showAvatar = false, className }: ListSkeletonProps) {
  return (
    <div className={cn('space-y-4', className)}>
      {[...Array(rows)].map((_, i) => (
        <div key={i} className="flex gap-3">
          {showAvatar && <Skeleton variant="circular" width={36} height={36} />}
          <div className="flex-1 space-y-2">
            <Skeleton variant="text" width="80%" />
            <Skeleton variant="text" width="40%" />
          </div>
        </div>
      ))}
    </div>
  )
}
