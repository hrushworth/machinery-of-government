import { getChildIds, govElements, type GovElement } from '../data/elements'

// An element often has several parents (a sponsoring department, its minister, its chief
// executive). The breadcrumb follows one line of accountability: organisations first, then ministers.
function parentRank(parent: GovElement): number {
  if (parent.category === 'department' || parent.category === 'body') return 0
  if (parent.subtype === 'cabinet-minister') return 1
  if (parent.subtype === 'junior-minister') return 2
  if (parent.subtype === 'prime-minister') return 3
  return 4
}

/** Ancestors of an element from the top down, not including the element itself. */
export function getBreadcrumb(elementId: string): GovElement[] {
  // Depth-first search for the first route that reaches the Prime Minister
  const climb = (id: string, visited: Set<string>): { path: GovElement[]; reachesPm: boolean } => {
    if (id === 'pm') return { path: [], reachesPm: true }
    const parents = (govElements[id]?.parentIds ?? [])
      .map(pid => govElements[pid])
      .filter((p): p is GovElement => !!p && !visited.has(p.id))
      // Cabinet membership isn't a reporting line; its members answer to the Prime Minister
      .map(p => (p.id === 'cabinet' ? govElements['pm'] : p))
      .sort((a, b) => parentRank(a) - parentRank(b))

    let fallback: GovElement[] = []
    for (const parent of parents) {
      const above = climb(parent.id, new Set([...visited, parent.id]))
      const path = [...above.path, parent]
      if (above.reachesPm) return { path, reachesPm: true }
      if (path.length > fallback.length) fallback = path
    }
    return { path: fallback, reachesPm: false }
  }

  const element = govElements[elementId]
  // Permanent secretaries, chief executives and chairs have no parent of their own:
  // place them under the organisation they lead
  if (element?.category === 'official' && element.id !== 'pm' && element.parentIds.length === 0) {
    const led = govElements[getChildIds(elementId)[0]]
    return led ? [...climb(led.id, new Set([elementId, led.id])).path, led] : []
  }
  return climb(elementId, new Set([elementId])).path
}
