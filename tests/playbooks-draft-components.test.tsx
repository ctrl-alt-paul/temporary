/**
 * React render tests for the Phase 4.3 draft-editing reusable components.
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ContentEditor } from '../src/features/playbooks/components/ContentEditor'
import { VersionDiffViewer } from '../src/features/playbooks/components/VersionDiffViewer'
import type { DiffPayload } from '../src/services/OsDefinitionService'

// ─── ContentEditor ─────────────────────────────────────────────────────────

describe('ContentEditor', () => {
  it('renders the textarea with the supplied value', () => {
    render(<ContentEditor value="hello world" format="markdown" onChange={() => {}} />)
    const textarea = screen.getByTestId('content-editor-textarea') as HTMLTextAreaElement
    expect(textarea.value).toBe('hello world')
  })

  it('calls onChange when the textarea is edited', () => {
    const onChange = vi.fn()
    render(<ContentEditor value="a" format="markdown" onChange={onChange} />)
    const textarea = screen.getByTestId('content-editor-textarea')
    fireEvent.change(textarea, { target: { value: 'ab' } })
    expect(onChange).toHaveBeenCalledWith('ab')
  })

  it('shows the format badge and a line count', () => {
    render(<ContentEditor value={'line1\nline2\nline3'} format="markdown" onChange={() => {}} />)
    expect(screen.getByText('markdown')).toBeInTheDocument()
    expect(screen.getByText('3 lines')).toBeInTheDocument()
  })

  it('shows singular "1 line" for a single-line value', () => {
    render(<ContentEditor value="hi" format="markdown" onChange={() => {}} />)
    expect(screen.getByText('1 line')).toBeInTheDocument()
  })

  it('does not surface a JSON error when format is markdown', () => {
    render(<ContentEditor value="not json {" format="markdown" onChange={() => {}} />)
    expect(screen.queryByTestId('content-editor-json-error')).toBeNull()
  })

  it('surfaces a JSON parse error inline when format is json', () => {
    render(<ContentEditor value="{not json" format="json" onChange={() => {}} />)
    expect(screen.getByTestId('content-editor-json-error')).toBeInTheDocument()
  })

  it('does not surface a JSON error for valid JSON', () => {
    render(<ContentEditor value='{"a":1}' format="json" onChange={() => {}} />)
    expect(screen.queryByTestId('content-editor-json-error')).toBeNull()
  })

  it('Format JSON button reformats the value via onChange', () => {
    const onChange = vi.fn()
    render(<ContentEditor value='{"a":1,"b":2}' format="json" onChange={onChange} />)
    fireEvent.click(screen.getByText('Format JSON'))
    expect(onChange).toHaveBeenCalledWith(JSON.stringify({ a: 1, b: 2 }, null, 2))
  })

  it('Format JSON button is disabled when JSON is invalid', () => {
    render(<ContentEditor value="{nope" format="json" onChange={() => {}} />)
    const btn = screen.getByText('Format JSON') as HTMLButtonElement
    expect(btn.disabled).toBe(true)
  })
})

// ─── VersionDiffViewer ─────────────────────────────────────────────────────

describe('VersionDiffViewer', () => {
  function makeDiff(overrides: Partial<DiffPayload> = {}): DiffPayload {
    return {
      definition: { id: 'def-1', key: 'engineering/feature', type: 'playbook' },
      base: {
        id: 'v1', definition_id: 'def-1', version_number: 1,
        content_format: 'markdown', content_body: 'a\nb\nc',
        metadata: null, change_summary: null, created_by: null,
        created_at: '2026-04-01T10:00:00Z', published_at: '2026-04-01T10:01:00Z',
      },
      head: {
        id: 'v2', definition_id: 'def-1', version_number: 2,
        content_format: 'markdown', content_body: 'a\nB\nc',
        metadata: null, change_summary: 'edit', created_by: 'tester',
        created_at: '2026-04-02T10:00:00Z', published_at: null,
      },
      format: 'markdown',
      same: false,
      lines: [
        { kind: 'unchanged', line: 'a' },
        { kind: 'removed',   line: 'b' },
        { kind: 'added',     line: 'B' },
        { kind: 'unchanged', line: 'c' },
      ],
      summary: { added: 1, removed: 1, unchanged: 2 },
      ...overrides,
    }
  }

  it('renders the +X / −Y / unchanged summary header', () => {
    render(<VersionDiffViewer diff={makeDiff()} />)
    expect(screen.getByText('+1')).toBeInTheDocument()
    expect(screen.getByText('−1')).toBeInTheDocument()
    expect(screen.getByText(/2 unchanged/)).toBeInTheDocument()
  })

  it('renders v1 → v2 baseline label when a published baseline exists', () => {
    render(<VersionDiffViewer diff={makeDiff()} />)
    expect(screen.getByText(/v1 → v2/)).toBeInTheDocument()
  })

  it('renders "no published baseline" when base is null', () => {
    render(<VersionDiffViewer diff={makeDiff({ base: null })} />)
    expect(screen.getByText(/no published baseline/)).toBeInTheDocument()
  })

  it('renders one line per diff op with the right kind class', () => {
    render(<VersionDiffViewer diff={makeDiff()} />)
    const added = screen.getAllByTestId('diff-line-added')
    const removed = screen.getAllByTestId('diff-line-removed')
    const unchanged = screen.getAllByTestId('diff-line-unchanged')
    expect(added.length).toBe(1)
    expect(removed.length).toBe(1)
    expect(unchanged.length).toBe(2)
  })

  it('shows "No changes" badge and no +/− stats when same=true', () => {
    render(<VersionDiffViewer diff={makeDiff({
      same: true,
      lines: [{ kind: 'unchanged', line: 'identical' }],
      summary: { added: 0, removed: 0, unchanged: 1 },
    })} />)
    expect(screen.getByText('No changes')).toBeInTheDocument()
    expect(screen.queryByText('+0')).toBeNull()
  })
})
