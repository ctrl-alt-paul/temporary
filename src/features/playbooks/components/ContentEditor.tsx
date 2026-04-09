/**
 * ContentEditor — single textarea editor for OS definition content_body.
 * For markdown content (playbooks/prompts) it renders a tall plain textarea.
 * For JSON content (validation/parser_contract/governance) it adds a small
 * "Format JSON" affordance and surfaces JSON parse errors inline.
 *
 * Phase 4.3 — read-only inspectors graduate to draft editing. No real
 * markdown preview yet (Phase 4.4 may add one).
 */
import { useMemo } from 'react'
import { Badge } from '@/components/ui'

interface ContentEditorProps {
  value: string
  format: 'markdown' | 'json' | 'text'
  onChange: (next: string) => void
  disabled?: boolean
}

export function ContentEditor({ value, format, onChange, disabled }: ContentEditorProps) {
  const isJson = format === 'json'
  const jsonError = useMemo(() => {
    if (!isJson || value.trim() === '') return null
    try {
      JSON.parse(value)
      return null
    } catch (err) {
      return (err as Error).message
    }
  }, [isJson, value])

  const handleFormat = () => {
    if (!isJson) return
    try {
      const pretty = JSON.stringify(JSON.parse(value), null, 2)
      onChange(pretty)
    } catch {
      // ignore — error is already surfaced via jsonError
    }
  }

  const lineCount = value.length === 0 ? 0 : value.split('\n').length

  return (
    <div className="space-y-2" data-testid="content-editor">
      <div className="flex items-center gap-2 justify-between text-xs text-text-tertiary">
        <div className="flex items-center gap-2">
          <Badge variant="default">{format}</Badge>
          <span>{lineCount} {lineCount === 1 ? 'line' : 'lines'}</span>
          {jsonError && (
            <span className="text-accent-red" data-testid="content-editor-json-error">
              JSON: {jsonError}
            </span>
          )}
        </div>
        {isJson && (
          <button
            type="button"
            onClick={handleFormat}
            disabled={disabled || !!jsonError}
            className="text-text-secondary hover:text-text-primary disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Format JSON
          </button>
        )}
      </div>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        spellCheck={false}
        className="w-full min-h-[400px] px-3 py-2 rounded-md bg-bg-tertiary border border-border text-text-primary placeholder:text-text-tertiary font-mono text-xs focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:border-accent-cyan resize-y disabled:opacity-60"
        data-testid="content-editor-textarea"
      />
    </div>
  )
}
