/**
 * @module components/org/OrgChartDecorations
 * Decorative connection line and dot components for the org chart tree.
 */

/** Vertical dashed line connector between org chart levels. */
export function VLine({ h = 40 }: { h?: number }) {
  return (
    <div className="flex justify-center" style={{ height: h }}>
      <div className="w-px h-full" style={{ borderLeft: '2px dashed rgba(0, 229, 255, 0.2)' }} />
    </div>
  )
}

/** Small decorative dot at connection points. */
export function Dot() {
  return (
    <div className="flex justify-center">
      <div className="w-3 h-3 rounded-full border-2 border-accent-cyan/40 bg-accent-cyan/15" />
    </div>
  )
}
