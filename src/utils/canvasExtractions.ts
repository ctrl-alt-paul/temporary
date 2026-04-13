/**
 * @module utils/canvasExtractions
 * Apply AI-extracted items to the Ideas Lab canvas — handles add, update, and remove.
 * Supports targeting by 4-char ID prefix or match text for update/remove actions.
 */
import type { CanvasState, CanvasItem, Extraction } from '@/services/IdeasService'
import {
  addCanvasItem, updateCanvasItem as updateCanvasItemApi, deleteCanvasItem,
} from '@/services/IdeasService'

/**
 * Find a canvas item by ID prefix or match text.
 * ID takes priority; falls back to substring match on content.
 */
function findTarget(items: CanvasItem[], idPrefix?: string | null, matchText?: string | null): CanvasItem | undefined {
  if (idPrefix) {
    const byId = items.find(i => i.id.startsWith(idPrefix))
    if (byId) return byId
  }
  if (matchText) {
    const lower = matchText.toLowerCase()
    return items.find(i => i.content.toLowerCase().includes(lower))
  }
  // Legacy fallback: match by first 20 chars of content
  return undefined
}

/**
 * Apply extractions to an idea's canvas.
 * Returns array of affected section names for flash animation.
 */
export async function applyExtractions(
  ideaId: string,
  extractions: Extraction[],
  canvas: CanvasState,
  msgId: string,
): Promise<string[]> {
  const affected: string[] = []

  for (const ext of extractions) {
    affected.push(ext.section)

    if (ext.action === 'add') {
      await addCanvasItem(ideaId, {
        section: ext.section,
        content: ext.content,
        priority: ext.priority || undefined,
        severity: ext.severity || undefined,
        blocking: ext.blocking,
        rationale: ext.rationale || undefined,
        sourceMessageId: msgId,
      })
    } else if (ext.action === 'update') {
      const sectionItems = canvas.sections[ext.section] || []
      const target = findTarget(sectionItems, (ext as any).id, (ext as any).match)
        // Legacy fallback for extractions without id/match
        ?? sectionItems.find(item =>
          item.content.toLowerCase().includes(ext.content.toLowerCase().slice(0, 20)) ||
          ext.content.toLowerCase().includes(item.content.toLowerCase().slice(0, 20))
        )
      if (target) {
        await updateCanvasItemApi(ideaId, target.id, {
          content: ext.content,
          ...(ext.priority ? { priority: ext.priority } : {}),
          ...(ext.severity ? { severity: ext.severity } : {}),
          ...(ext.rationale ? { rationale: ext.rationale } : {}),
        })
      } else {
        await addCanvasItem(ideaId, {
          section: ext.section,
          content: ext.content,
          priority: ext.priority || undefined,
          severity: ext.severity || undefined,
          blocking: ext.blocking,
          rationale: ext.rationale || undefined,
          sourceMessageId: msgId,
        })
      }
    } else if (ext.action === 'remove') {
      const sectionItems = canvas.sections[ext.section] || []
      const target = findTarget(sectionItems, (ext as any).id, (ext as any).match)
        ?? sectionItems.find(item =>
          item.content.toLowerCase().includes(ext.content.toLowerCase().slice(0, 20)) ||
          ext.content.toLowerCase().includes(item.content.toLowerCase().slice(0, 20))
        )
      if (target) {
        await deleteCanvasItem(ideaId, target.id)
      }
    }
  }

  return [...new Set(affected)]
}
