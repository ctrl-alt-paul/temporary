/**
 * @module utils/canvasExtractions
 * Apply AI-extracted items to the Ideas Lab canvas — handles add, update, and remove.
 */
import type { CanvasState, Extraction } from '@/services/IdeasService'
import {
  addCanvasItem, updateCanvasItem as updateCanvasItemApi, deleteCanvasItem,
} from '@/services/IdeasService'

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
      const match = sectionItems.find(item =>
        item.content.toLowerCase().includes(ext.content.toLowerCase().slice(0, 20)) ||
        ext.content.toLowerCase().includes(item.content.toLowerCase().slice(0, 20))
      )
      if (match) {
        await updateCanvasItemApi(ideaId, match.id, {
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
      const match = sectionItems.find(item =>
        item.content.toLowerCase().includes(ext.content.toLowerCase().slice(0, 20)) ||
        ext.content.toLowerCase().includes(item.content.toLowerCase().slice(0, 20))
      )
      if (match) {
        await deleteCanvasItem(ideaId, match.id)
      }
    }
  }

  return [...new Set(affected)]
}
