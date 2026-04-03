/**
 * @module components/chat/CopyMessageButton
 * Copy-to-clipboard button with brief check animation after copy.
 */
import { useState } from 'react'
import { Check, Copy } from 'lucide-react'

/** Small copy-to-clipboard button; shows Check icon briefly after copy. */
export function CopyMessageButton({ text, className = '' }: { text: string; className?: string }) {
  const [copied, setCopied] = useState(false)
  const handleCopy = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!text.trim()) return
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  if (!text.trim()) return null
  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={copied ? 'Copied' : 'Copy to clipboard'}
      title={copied ? 'Copied' : 'Copy to clipboard'}
      className={`p-1 rounded text-text-tertiary hover:text-text-primary hover:bg-bg-secondary/80 transition-colors focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 ${className}`}
    >
      {copied ? <Check className="w-3.5 h-3.5 text-accent-green" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  )
}
