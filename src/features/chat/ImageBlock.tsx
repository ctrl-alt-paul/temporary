/**
 * @module components/chat/ImageBlock
 * Image display in chat messages: thumbnail with click-to-expand, or placeholder
 * when gateway has stripped base64 data from history.
 */
import { ImageOff } from 'lucide-react'
import type { ContentBlock } from '@/types'

/** Normalise an image content block to a data URL for display. */
export function imageBlockToDataUrl(block: ContentBlock): string | null {
  if (block.type !== 'image' || !block.data) return null
  if (block.data.startsWith('data:')) return block.data
  return `data:${block.mimeType || 'image/png'};base64,${block.data}`
}

/** Image in message: thumbnail (click to expand) or placeholder when data stripped. */
export function ImageBlock({
  block,
  onExpand,
}: {
  block: ContentBlock
  onExpand: (dataUrl: string) => void
}) {
  const dataUrl = imageBlockToDataUrl(block)
  if (dataUrl) {
    return (
      <div className="mt-1">
        <button
          type="button"
          onClick={() => onExpand(dataUrl)}
          className="block w-full text-left rounded overflow-hidden focus:outline-none focus:ring-2 focus:ring-accent-cyan/50"
        >
          <img src={dataUrl} alt="" className="max-w-full rounded max-h-48 object-contain cursor-pointer" />
        </button>
      </div>
    )
  }
  return (
    <div className="mt-1">
      <button
        type="button"
        title="Image not stored in history (gateway omits for size)"
        className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md bg-bg-tertiary/80 text-text-tertiary text-xs hover:bg-bg-tertiary transition-colors"
      >
        <ImageOff className="w-3.5 h-3.5" />
        Image {block.bytes != null ? `(${(block.bytes / 1024).toFixed(1)} KB)` : ''}
      </button>
    </div>
  )
}
