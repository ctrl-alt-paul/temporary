/**
 * DraftEditorPanel — handles the full draft → edit → diff → publish flow
 * for an OS definition. Mounts on the Overview tab when the user clicks
 * "Edit" (or when an existing draft is open).
 *
 * Behaviour:
 *   - If the definition has an existing draft (latest version with
 *     published_at = null), opens it for editing.
 *   - Otherwise creates a new draft via createDraftVersion (server copies
 *     the published content as the starting point).
 *   - Save calls updateDraftVersion. No autosave; explicit save only.
 *   - Diff is fetched on demand from getVersionDiff.
 *   - Publish opens a confirmation dialog and calls publishDraftVersion
 *     with expected_current_version_id from the loaded definition (stale
 *     publish protection).
 *
 * Phase 4.3 — first frontend mutation surface for definition content.
 */
import { useState, useEffect, useCallback } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Card, CardContent, Button, ConfirmDialog, ErrorCard, ListSkeleton, Badge } from '@/components/ui'
import {
  createDraftVersion,
  updateDraftVersion,
  publishDraftVersion,
  getDefinitionVersions,
  getVersionDiff,
} from '@/services/OsDefinitionService'
import type { OsDefinitionDetail, OsDefinitionVersion } from '@/services/OsDefinitionService'
import { ContentEditor } from './ContentEditor'
import { VersionDiffViewer } from './VersionDiffViewer'

interface DraftEditorPanelProps {
  detail: OsDefinitionDetail
  onDiscard: () => void
}

export function DraftEditorPanel({ detail, onDiscard }: DraftEditorPanelProps) {
  const queryClient = useQueryClient()
  const { definition, current_version } = detail

  // Find or create the draft version on first render.
  const versionsQuery = useQuery({
    queryKey: ['os-definition-versions', definition.id],
    queryFn: () => getDefinitionVersions(definition.id),
  })

  const existingDraft = versionsQuery.data?.versions.find((v) => v.published_at == null) ?? null

  const createMutation = useMutation({
    mutationFn: () => createDraftVersion(definition.id, {
      content_format: current_version?.content_format ?? 'markdown',
      change_summary: 'edit',
    }),
    onSuccess: ({ version }) => {
      queryClient.setQueryData(['os-definition-versions', definition.id], (prev: any) => ({
        versions: [version, ...(prev?.versions ?? [])],
      }))
      setDraftVersionId(version.id)
      setBuffer(version.content_body)
      setBaselineBody(version.content_body)
    },
  })

  const [draftVersionId, setDraftVersionId] = useState<string | null>(null)
  const [buffer, setBuffer] = useState<string>('')
  const [baselineBody, setBaselineBody] = useState<string>('')
  const [showDiff, setShowDiff] = useState(false)
  const [showPublishConfirm, setShowPublishConfirm] = useState(false)
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false)

  // Bootstrap once versions have loaded.
  useEffect(() => {
    if (!versionsQuery.data || draftVersionId) return
    if (existingDraft) {
      setDraftVersionId(existingDraft.id)
      setBuffer(existingDraft.content_body)
      setBaselineBody(existingDraft.content_body)
    } else if (!createMutation.isPending && !createMutation.data) {
      createMutation.mutate()
    }
  }, [versionsQuery.data, existingDraft, draftVersionId, createMutation])

  const draftVersion: OsDefinitionVersion | null =
    (existingDraft && draftVersionId === existingDraft.id ? existingDraft : null)
    ?? createMutation.data?.version
    ?? null

  const updateMutation = useMutation({
    mutationFn: () => {
      if (!draftVersionId) throw new Error('no draft version id')
      return updateDraftVersion(draftVersionId, { content_body: buffer })
    },
    onSuccess: ({ version }) => {
      setBaselineBody(version.content_body)
      queryClient.invalidateQueries({ queryKey: ['os-definition-versions', definition.id] })
    },
  })

  const publishMutation = useMutation({
    mutationFn: () => {
      if (!draftVersionId) throw new Error('no draft version id')
      return publishDraftVersion(draftVersionId, {
        expected_current_version_id: definition.current_version_id ?? null,
      })
    },
    onSuccess: () => {
      setShowPublishConfirm(false)
      setDraftVersionId(null)
      queryClient.invalidateQueries({ queryKey: ['os-definition-detail', definition.id] })
      queryClient.invalidateQueries({ queryKey: ['os-definition-versions', definition.id] })
      onDiscard() // close the editor; detail page will refresh
    },
  })

  const diffQuery = useQuery({
    queryKey: ['os-definition-version-diff', draftVersionId, baselineBody],
    queryFn: () => getVersionDiff(draftVersionId!),
    enabled: showDiff && !!draftVersionId,
  })

  const dirty = buffer !== baselineBody
  const isLoading = versionsQuery.isLoading || createMutation.isPending
  const loadError = versionsQuery.error ?? createMutation.error

  const handleSave = useCallback(() => {
    if (!dirty) return
    updateMutation.mutate()
  }, [dirty, updateMutation])

  /**
   * Close the editor. If there are unsaved changes, open a confirmation
   * dialog first so a misclick doesn't lose the buffer. The persisted
   * draft is left intact in either case — only the in-memory buffer is
   * discarded — but unsaved edits never reach the server, so this is
   * the only chance to recover them.
   */
  const handleClose = useCallback(() => {
    if (dirty) {
      setShowDiscardConfirm(true)
      return
    }
    onDiscard()
  }, [dirty, onDiscard])

  if (isLoading) {
    return <Card><CardContent className="p-4"><ListSkeleton rows={4} /></CardContent></Card>
  }
  if (loadError) {
    return <ErrorCard error={loadError as Error} />
  }
  if (!draftVersion) return null

  return (
    <Card>
      <CardContent className="p-4 space-y-4" data-testid="draft-editor-panel">
        <header className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Badge variant="warning" dot>draft v{draftVersion.version_number}</Badge>
            {dirty && <Badge variant="amber">unsaved changes</Badge>}
            {updateMutation.isSuccess && !dirty && (
              <Badge variant="success">saved</Badge>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowDiff((v) => !v)}
              disabled={dirty}
              title={dirty ? 'Save first to view diff' : 'Compare against published'}
            >
              {showDiff ? 'Hide diff' : 'View diff'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleSave}
              disabled={!dirty || updateMutation.isPending}
            >
              {updateMutation.isPending ? 'Saving…' : 'Save draft'}
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setShowPublishConfirm(true)}
              disabled={dirty || publishMutation.isPending}
              title={dirty ? 'Save before publishing' : 'Publish this draft'}
            >
              Publish
            </Button>
            <Button variant="secondary" size="sm" onClick={handleClose} data-testid="draft-editor-close-button">
              Close
            </Button>
          </div>
        </header>

        {updateMutation.error && (
          <p className="text-xs text-accent-red" data-testid="draft-editor-error">
            Failed to save: {(updateMutation.error as Error).message}
          </p>
        )}
        {publishMutation.error && (
          <p className="text-xs text-accent-red" data-testid="publish-error">
            Failed to publish: {(publishMutation.error as Error).message}
          </p>
        )}

        <ContentEditor
          value={buffer}
          format={draftVersion.content_format}
          onChange={setBuffer}
          disabled={updateMutation.isPending || publishMutation.isPending}
        />

        {showDiff && (
          <div data-testid="draft-editor-diff">
            {diffQuery.isLoading ? (
              <ListSkeleton rows={3} />
            ) : diffQuery.error ? (
              <ErrorCard error={diffQuery.error as Error} />
            ) : diffQuery.data ? (
              <VersionDiffViewer diff={diffQuery.data} />
            ) : null}
          </div>
        )}

        <ConfirmDialog
          open={showPublishConfirm}
          title={`Publish v${draftVersion.version_number}?`}
          message={
            `This replaces the current published version of ` +
            `'${definition.key}'. The change is immediately visible to consumers.`
          }
          confirmLabel={publishMutation.isPending ? 'Publishing…' : 'Publish'}
          confirmVariant="primary"
          onCancel={() => setShowPublishConfirm(false)}
          onConfirm={() => publishMutation.mutate()}
        />

        <ConfirmDialog
          open={showDiscardConfirm}
          title="Discard unsaved changes?"
          message={
            "Your edits to this draft haven't been saved. " +
            "Closing now will discard the in-memory buffer; the last saved draft is preserved."
          }
          confirmLabel="Discard changes"
          confirmVariant="danger"
          onCancel={() => setShowDiscardConfirm(false)}
          onConfirm={() => { setShowDiscardConfirm(false); onDiscard() }}
        />
      </CardContent>
    </Card>
  )
}
