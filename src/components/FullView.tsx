import React, { useEffect, useRef, useCallback } from 'react'
import cytoscape from 'cytoscape'
import { govElements } from '../data/elements'
import { CHART_COLOURS, ELEMENT_STYLES, chartTheme, elementNodeStyles, getElementColor } from '../utils/colors'
import { drawGraphLabels, type GraphLabel } from '../utils/graphLabels'
import { getBreadcrumb } from '../utils/breadcrumb'
import './FullView.css'

interface FullViewProps {
  onSelectElement: (id: string) => void
  onDeselect: () => void
  onReset?: () => void  // extra reset callback (e.g. clear jurisdiction filter)
  selectedElementId: string | null
  previewedElementId: string | null
  darkMode: boolean
  highlightIds: string[] | null      // when set (search active), these nodes are highlighted/faded
  jurisdictionIds: string[] | null   // when set, non-matching nodes are removed and layout restructured
  isMobile: boolean
}

// Build adjacency sets for all elements once at module level
const _allParents = new Map<string, Set<string>>()
const _allChildren = new Map<string, Set<string>>()
for (const el of Object.values(govElements)) {
  if (!_allChildren.has(el.id)) _allChildren.set(el.id, new Set())
  if (!_allParents.has(el.id)) _allParents.set(el.id, new Set())
  for (const pid of el.parentIds) {
    if (!_allChildren.has(pid)) _allChildren.set(pid, new Set())
    _allChildren.get(pid)!.add(el.id)
    _allParents.get(el.id)!.add(pid)
  }
  for (const pid of el.secondaryParentIds ?? []) {
    if (!_allChildren.has(pid)) _allChildren.set(pid, new Set())
    _allChildren.get(pid)!.add(el.id)
    _allParents.get(el.id)!.add(pid)
  }
}

// ── Tier assignment ──────────────────────────────────────────────────────────
// Ring 0 : PM
// Ring 1 : Cabinet ministers
// Ring 2 : Junior ministers
// Ring 3 : Ministerial departments (+ non-ministerial departments)
// Ring 4 : Executive agencies + division-directorates
// Ring 5+ : Everything else, by BFS distance from any ring-1-to-4 node

function assignTier(id: string): number {
  const el = govElements[id]
  if (!el) return 99
  if (id === 'pm') return 0
  if (el.category === 'official' && el.subtype === 'cabinet-minister') return 1
  if (el.category === 'official' && el.subtype === 'junior-minister') return 2
  if (el.category === 'department' && (el.subtype === 'ministerial' || el.subtype === 'non-ministerial')) return 3
  if (el.category === 'department' && (el.subtype === 'agency' || el.subtype === 'division-directorate')) return 4
  return -1 // needs BFS
}

function computeTiers(includedIds?: Set<string>): Map<string, number> {
  const include = (id: string) => !includedIds || includedIds.has(id)
  const tiers = new Map<string, number>()

  // Pass 1: assign fixed tiers
  for (const id of Object.keys(govElements)) {
    if (!include(id)) continue
    const t = assignTier(id)
    if (t >= 0) tiers.set(id, t)
  }

  // Pass 2: BFS from all tier-1-to-4 nodes outward for the remainder,
  // starting at distance 1 from the outermost fixed ring (ring 4)
  // so ring 5 = directly connected to a ring-4 node, etc.
  const queue: Array<{ id: string; tier: number }> = []
  for (const [id, t] of tiers) {
    if (t >= 1 && t <= 4) {
      queue.push({ id, tier: t })
    }
  }

  while (queue.length > 0) {
    const { id, tier } = queue.shift()!
    const neighbours = [
      ...(_allChildren.get(id) ?? []),
      ...(_allParents.get(id) ?? []),
    ]
    for (const nid of neighbours) {
      if (!include(nid)) continue
      const nel = govElements[nid]
      if (!nel || tiers.has(nid) || nel.category === 'group') continue
      // Civil servants and independents are placed in pass 3 (half-rings), not BFS
      if (nel.category === 'official' && (nel.subtype === 'civil-servant' || nel.subtype === 'independent')) continue
      const newTier = Math.max(5, tier + 1)
      tiers.set(nid, newTier)
      queue.push({ id: nid, tier: newTier })
    }
  }

  // Pass 3: place civil servants and independents on a half-ring between their
  // youngest child's ring and the ring inside it. e.g. a perm sec whose department
  // is on ring 3 goes on ring 2.5 — its own dedicated ring between 2 and 3.
  for (const id of Object.keys(govElements)) {
    if (!include(id)) continue
    const el = govElements[id]
    if (el.category !== 'official') continue
    if (el.subtype !== 'civil-servant' && el.subtype !== 'independent') continue
    if (tiers.has(id)) continue

    const children = _allChildren.get(id) ?? new Set()
    let minChildTier = Infinity
    for (const cid of children) {
      if (!include(cid)) continue
      const ct = tiers.get(cid)
      if (ct != null && ct < minChildTier) minChildTier = ct
    }

    if (minChildTier < Infinity) {
      tiers.set(id, minChildTier - 0.5)
    }
    // else: still unassigned — falls through to disconnected catch-all below
  }

  // Anything still unassigned (completely disconnected) goes on a far ring
  for (const id of Object.keys(govElements)) {
    if (!include(id)) continue
    if (!tiers.has(id)) tiers.set(id, 12)
  }

  return tiers
}

const tierMap = computeTiers()

// ── Position building ─────────────────────────────────────────────────────────
// Nodes in each ring are placed near their parents' angular positions so that
// children cluster angularly below their parents rather than being spread randomly.

// Normalise an angle into [0, 2π)
function normaliseAngle(a: number): number {
  return ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
}

// Mean angle of a list of angles, handling the wraparound discontinuity at 0/2π
function meanAngle(angles: number[]): number {
  if (angles.length === 0) return 0
  const sinSum = angles.reduce((s, a) => s + Math.sin(a), 0)
  const cosSum = angles.reduce((s, a) => s + Math.cos(a), 0)
  return Math.atan2(sinSum / angles.length, cosSum / angles.length)
}

// Per-ring metadata used for the regular layout and for arranging around a selection
interface RingData {
  tier: number
  radius: number
  // Nodes in their sorted order around the ring (index 0 = base rotation offset 0)
  orderedIds: string[]
  // Base angle for slot i: step * i  (rotation offset is added on top)
  step: number
  // The rotation offset chosen at build time (index of slot 0 in the full circle)
  baseRotation: number
}

const ringRadius = (tier: number) => {
  // Integer tiers have fixed radii; fractional tiers (e.g. 2.5) interpolate between neighbours
  const integerRadii = (t: number) => {
    const baseRadii: Record<number, number> = { 0: 0, 1: 180, 2: 330, 3: 520, 4: 720 }
    return baseRadii[t] ?? 720 + (t - 4) * 220
  }
  const floor = Math.floor(tier)
  if (tier === floor) return integerRadii(floor)
  const frac = tier - floor
  return integerRadii(floor) + frac * (integerRadii(floor + 1) - integerRadii(floor))
}

function buildPositions(tiers: Map<string, number>): {
  positions: Map<string, { x: number; y: number }>
  rings: Map<number, RingData>
} {
  const byTier = new Map<number, string[]>()
  for (const [id, t] of tiers) {
    if (!byTier.has(t)) byTier.set(t, [])
    byTier.get(t)!.push(id)
  }

  const positions = new Map<string, { x: number; y: number }>()
  const nodeAngles = new Map<string, number>()
  const rings = new Map<number, RingData>()

  positions.set('pm', { x: 0, y: 0 })
  nodeAngles.set('pm', 0)

  const sortedTiers = [...byTier.keys()].sort((a, b) => a - b)

  for (const t of sortedTiers) {
    const ids = (byTier.get(t) ?? []).filter(id => id !== 'pm')
    const n = ids.length
    if (n === 0) continue
    const radius = ringRadius(t)

    // Target angle for each node = mean angle of already-placed parents
    const targetAngles = new Map<string, number>()
    for (const id of ids) {
      const parentAngles: number[] = []
      for (const pid of (_allParents.get(id) ?? [])) {
        if (nodeAngles.has(pid)) parentAngles.push(nodeAngles.get(pid)!)
      }
      targetAngles.set(id, parentAngles.length > 0 ? meanAngle(parentAngles) : -Math.PI / 2)
    }

    // Sort by target angle so clusters are adjacent
    ids.sort((a, b) => {
      const ta = normaliseAngle(targetAngles.get(a)!)
      const tb = normaliseAngle(targetAngles.get(b)!)
      return ta - tb
    })

    const step = (2 * Math.PI) / n

    // Find the rotation that minimises total angular deviation from targets
    let bestRotation = 0
    let bestCost = Infinity
    for (let r = 0; r < n; r++) {
      let cost = 0
      for (let i = 0; i < n; i++) {
        const placed = normaliseAngle(step * ((i + r) % n))
        const target = normaliseAngle(targetAngles.get(ids[i])!)
        let diff = Math.abs(placed - target)
        if (diff > Math.PI) diff = 2 * Math.PI - diff
        cost += diff
      }
      if (cost < bestCost) { bestCost = cost; bestRotation = r }
    }

    for (let i = 0; i < n; i++) {
      const angle = step * ((i + bestRotation) % n)
      const id = ids[i]
      positions.set(id, { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius })
      nodeAngles.set(id, angle)
    }

    rings.set(t, { tier: t, radius, orderedIds: [...ids], step, baseRotation: bestRotation })
  }

  return { positions, rings }
}

const { positions: nodePositions, rings: ringData } = buildPositions(tierMap)

// ── Layout around a selection ─────────────────────────────────────────────────
// The selected node sits at the bottom of its ring, on the chart's vertical centre line.
// On every ring the nodes linked to it (all ancestors, direct children) are gathered next to
// each other around that line, and the rest of the ring is spread over what remains.
// Ancestors are therefore always above the selected node, and children further out.

const DOWN = Math.PI / 2 // angle of the bottom of a ring

interface Polar { angle: number; radius: number }
interface Point { x: number; y: number }
interface Arrangement {
  places: Map<string, Polar>
  camera: { zoom: number; centre: Point } // centre = chart point shown in the middle of the view
}

const FOCUS_MARGIN = { top: 75, bottom: 95, side: 150 } // screen px kept clear for labels and the toolbar
const LINKED_SPACING = 120              // preferred screen px between linked neighbours on a ring
const SIDESTEP = 85                     // screen px a lone node moves off the centre line
const MAX_HALF_SPAN = Math.PI * 0.47    // linked nodes stay within the lower half of their ring
const MIN_CLEAR_HALF_ANGLE = Math.PI / 7 // space kept clear of unlinked nodes around the centre line

// Position of each element type in the legend, used to keep types together
const typeOrder = Object.entries(ELEMENT_STYLES).flatMap(([category, subtypes]) => Object.keys(subtypes).map(subtype => `${category}/${subtype}`))
const typeRank = (id: string) => typeOrder.indexOf(`${govElements[id].category}/${govElements[id].subtype}`)

/** All ancestors (the main line of accountability first) and the direct children of an element. */
function getLinked(id: string): { ancestors: string[]; children: string[] } {
  const ancestors = new Set<string>()
  const queue = [...(_allParents.get(id) ?? [])]
  while (queue.length > 0) {
    const pid = queue.shift()!
    if (!govElements[pid] || pid === id || ancestors.has(pid)) continue
    ancestors.add(pid)
    queue.push(...(_allParents.get(pid) ?? []))
  }
  const mainLine = getBreadcrumb(id).map(el => el.id).filter(pid => ancestors.has(pid))
  return {
    ancestors: [...new Set([...mainLine, ...ancestors])],
    children: [...(_allChildren.get(id) ?? [])].filter(cid => govElements[cid] && cid !== id && !ancestors.has(cid)),
  }
}

function basePlaces(rings: Map<number, RingData>): Map<string, Polar> {
  const places = new Map<string, Polar>([['pm', { angle: DOWN, radius: 0 }]])
  for (const { orderedIds, step, baseRotation, radius } of rings.values()) {
    orderedIds.forEach((id, i) => places.set(id, { angle: step * ((i + baseRotation) % orderedIds.length), radius }))
  }
  return places
}

function arrangeAround(
  selectedId: string,
  tiers: Map<string, number>,
  rings: Map<number, RingData>,
  viewport: { width: number; height: number },
): Arrangement {
  const places = basePlaces(rings)
  // Everything hangs off the PM, so the regular rings already are the arrangement
  if (selectedId === 'pm') return { places, camera: { zoom: DEFAULT_ZOOM, centre: { x: 0, y: 0 } } }

  const inChart = (id: string) => tiers.has(id) && govElements[id].category !== 'group'
  const linked = getLinked(selectedId)
  const ancestors = linked.ancestors.filter(inChart)
  const children = linked.children.filter(inChart)
  const selectedTier = tiers.get(selectedId)!

  // A linked node normally stays on its own ring. Where that would put a parent level with or
  // below its child, it moves to the half-ring in between for as long as the selection lasts.
  const levels = new Map([selectedId, ...ancestors, ...children].map(id => [id, tiers.get(id)!]))
  for (let pass = 0, changed = true; changed && pass < 10; pass++) {
    changed = false
    for (const id of ancestors) {
      if (id === 'pm') continue
      for (const cid of _allChildren.get(id) ?? []) {
        if (cid !== selectedId && !ancestors.includes(cid)) continue
        const limit = Math.max(0.5, (levels.get(cid) ?? Infinity) - 0.5)
        if (levels.get(id)! > limit) { levels.set(id, limit); changed = true }
      }
    }
  }
  for (const id of children) {
    if (levels.get(id)! <= selectedTier) levels.set(id, selectedTier + 0.5)
  }

  const byLevel = new Map<number, string[]>()
  for (const [id, level] of levels) byLevel.set(level, [...(byLevel.get(level) ?? []), id])
  const sortedLevels = [...byLevel.keys()].sort((a, b) => a - b)

  // Camera: the whole chain from top to bottom, with the selected node centred horizontally
  const top = ringRadius(sortedLevels[0])
  const bottom = ringRadius(sortedLevels[sortedLevels.length - 1])
  const usableHeight = Math.max(100, viewport.height - FOCUS_MARGIN.top - FOCUS_MARGIN.bottom)
  const zoom = Math.min(MAX_FOCUS_ZOOM, Math.max(0.2, usableHeight / Math.max(1, bottom - top)))
  const centre = { x: 0, y: (top + bottom) / 2 + (FOCUS_MARGIN.bottom - FOCUS_MARGIN.top) / 2 / zoom }
  const halfWidth = Math.max(60, viewport.width / 2 - Math.min(FOCUS_MARGIN.side, viewport.width / 8)) / zoom

  // Linked nodes, from the inside out so that each ring can follow the order of the one above
  const mainLine = new Set(getBreadcrumb(selectedId).map(el => el.id))
  const baseAngles = new Map([...places].map(([id, p]) => [id, p.angle]))
  const halfSpans = new Map<number, number>()
  for (const level of sortedLevels) {
    const ids = byLevel.get(level)!
    const radius = ringRadius(level)
    if (radius === 0) continue // the PM

    const sortKey = (id: string) => {
      const above = [...(_allParents.get(id) ?? [])].filter(pid => pid !== 'pm' && levels.has(pid) && halfSpans.has(levels.get(pid)!))
      return above.length ? above.reduce((sum, pid) => sum + places.get(pid)!.angle, 0) / above.length : DOWN
    }
    // Grouped by type in legend order, left to right (angles at the bottom of a ring run right to left)
    const keys = new Map(ids.map(id => [id, sortKey(id)]))
    ids.sort((a, b) => typeRank(b) - typeRank(a) || keys.get(a)! - keys.get(b)! || normaliseAngle(baseAngles.get(a)!) - normaliseAngle(baseAngles.get(b)!))
    // On the innermost ring nothing above sets the order: put the main line in the middle
    const main = ids.findIndex(id => mainLine.has(id))
    if (main >= 0 && new Set(keys.values()).size === 1) {
      const [id] = ids.splice(main, 1)
      ids.splice(Math.floor(ids.length / 2), 0, id)
    }

    let reach = radius > halfWidth ? Math.min(MAX_HALF_SPAN, Math.asin(halfWidth / radius)) : MAX_HALF_SPAN
    if (top > 0) reach = Math.min(reach, Math.max(0.7, Math.acos(top / radius))) // don't climb out of view

    // The line from minister to department to body runs down the centre. Put that ring's member
    // of the main line exactly on it, and move any other ancestor (a permanent secretary or
    // chair, say) aside so the line doesn't pass through it. Half-rings step right and whole
    // rings left, so that lines from off-centre ministers miss the officials below them too.
    const middle = (ids.length - 1) / 2
    const mainIndex = ids.findIndex(id => mainLine.has(id))
    let shift = 0 // in steps along the ring
    if (mainIndex >= 0 && Math.abs(mainIndex - middle) < 1) shift = middle - mainIndex
    else if (level < selectedTier && ids.length % 2 === 1) shift = (ids.length === 1 ? 1 : 0.5) * (Number.isInteger(level) ? 1 : -1)

    const steps = ids.length - 1 + 2 * Math.abs(shift)
    const preferred = (ids.length === 1 ? SIDESTEP : LINKED_SPACING) / zoom / radius
    const spacing = steps > 0 ? Math.min(preferred, (2 * reach) / steps) : 0
    halfSpans.set(level, (spacing * steps) / 2)
    ids.forEach((id, i) => places.set(id, { angle: DOWN + (i - middle + shift) * spacing, radius }))
  }

  // Everything else keeps its order around the ring, leaving the linked part clear
  for (const ring of rings.values()) {
    const { orderedIds, radius, tier } = ring
    const others = orderedIds.filter(id => !levels.has(id))
    if (others.length === 0) continue
    const halfSpan = halfSpans.get(tier)
    const clear = Math.max(MIN_CLEAR_HALF_ANGLE, (halfSpan ?? 0) + 60 / radius)
    // Start from the node that follows the gap, so that the ring moves as little as possible
    const anchor = orderedIds.find(id => id === selectedId) ?? orderedIds.find(id => levels.get(id) === tier)
    const from = anchor ? baseAngles.get(anchor)! : DOWN
    others.sort((a, b) => normaliseAngle(baseAngles.get(a)! - from) - normaliseAngle(baseAngles.get(b)! - from))
    const step = (2 * (Math.PI - clear)) / Math.max(1, others.length - 1)
    others.forEach((id, i) => places.set(id, { angle: DOWN + clear + i * step, radius }))
  }

  return { places, camera: { zoom, centre } }
}

// ── Labels ───────────────────────────────────────────────────────────────────
// Landmarks shown when nothing is selected: the PM and departments, ministerial first
const landmarkIds = [
  'pm',
  ...Object.values(govElements).filter(el => el.subtype === 'ministerial').map(el => el.id),
  ...Object.values(govElements).filter(el => el.subtype === 'non-ministerial').map(el => el.id),
]

const DEFAULT_ZOOM = 0.35
const MAX_FOCUS_ZOOM = 1.1

export default function FullView({ onSelectElement, onDeselect, onReset, selectedElementId, previewedElementId, darkMode, highlightIds, jurisdictionIds, isMobile }: FullViewProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const cyRef = useRef<cytoscape.Core | null>(null)
  const pinnedIdRef = useRef<string | null>(null)
  // True while the search matches are what the chart shows at rest (i.e. when nothing is hovered).
  // Selecting an element hands over to that element until the search next changes.
  const searchActiveRef = useRef(false)
  const highlightIdsRef = useRef<string[] | null>(null)
  const tooltipRef = useRef<HTMLDivElement>(null)
  const tooltipActiveRef = useRef(false)
  const prevSelectedIdRef = useRef<string | null>(null)
  const prevPreviewedIdRef = useRef<string | null>(null)
  const previewedElementIdRef = useRef<string | null>(null)
  const isMobileRef = useRef(isMobile)
  const removedElementsRef = useRef<cytoscape.CollectionReturnValue | null>(null)
  const jurisdictionActiveRef = useRef(false)
  // Current ring data — module-level by default, replaced with filtered data when jurisdiction is active
  const currentTierMapRef = useRef<Map<string, number>>(tierMap)
  const currentRingDataRef = useRef<Map<number, RingData>>(ringData)
  const labelCanvasRef = useRef<HTMLCanvasElement>(null)
  // IDs to label in priority order; null = landmarks (PM and departments)
  const labelIdsRef = useRef<string[] | null>(null)
  const darkModeRef = useRef(darkMode)
  const selectedElementIdRef = useRef(selectedElementId)
  const viewportSizeRef = useRef({ width: 0, height: 0 })
  const movementRef = useRef({ frame: 0, endsAt: 0 }) // the ring movement in progress, if any
  const resizeTimerRef = useRef(0)

  const drawLabels = useCallback(() => {
    const cy = cyRef.current
    const canvas = labelCanvasRef.current
    if (!cy || !canvas) return
    const emphasised = [selectedElementIdRef.current, previewedElementIdRef.current].filter((id): id is string => !!id)
    const ids = new Set([...emphasised, ...(labelIdsRef.current ?? landmarkIds)])
    const labels: GraphLabel[] = [...ids].map(id => emphasised.includes(id)
      ? { id, text: govElements[id]?.name ?? id, emphasis: true }
      : { id, text: govElements[id]?.shortName ?? govElements[id]?.name ?? id })
    drawGraphLabels(cy, canvas, labels, darkModeRef.current)
  }, [])

  // Keep the same point of the chart in the middle when side panes open, close or resize
  const syncViewportSize = useCallback((cy: cytoscape.Core) => {
    cy.resize()
    const width = cy.width()
    const height = cy.height()
    const prev = viewportSizeRef.current
    if (prev.width && width && (prev.width !== width || prev.height !== height)) {
      cy.panBy({ x: (width - prev.width) / 2, y: (height - prev.height) / 2 })
    }
    if (width) viewportSizeRef.current = { width, height }
  }, [])

  // Move nodes to new places along the arcs of their rings
  const moveNodes = useCallback((cy: cytoscape.Core, places: Map<string, Polar>, duration: number) => {
    cancelAnimationFrame(movementRef.current.frame)
    const start = performance.now()
    movementRef.current.endsAt = start + duration

    const moves: Array<{ node: cytoscape.NodeSingular; from: Polar; turn: number; to: Polar }> = []
    cy.nodes().forEach(node => {
      const to = places.get(node.id())
      if (!to) return
      const { x, y } = node.position()
      const radius = Math.hypot(x, y)
      const from = { angle: radius > 1 ? Math.atan2(y, x) : to.angle, radius }
      let turn = normaliseAngle(to.angle - from.angle) // the shorter way round
      if (turn > Math.PI) turn -= 2 * Math.PI
      if (Math.abs(turn) * radius > 0.1 || Math.abs(to.radius - radius) > 0.1) moves.push({ node, from, turn, to })
    })

    const step = (now: number) => {
      const progress = duration > 0 ? Math.min(Math.max(0, now - start) / duration, 1) : 1
      const t = progress * progress * (3 - 2 * progress)
      cy.batch(() => {
        for (const { node, from, turn, to } of moves) {
          const angle = from.angle + turn * t
          const radius = from.radius + (to.radius - from.radius) * t
          node.position({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius })
        }
      })
      if (progress < 1) movementRef.current.frame = requestAnimationFrame(step)
    }
    movementRef.current.frame = requestAnimationFrame(step)
  }, [])

  // Lay the rings out around an element and frame it with its relations, or with null return
  // them to their regular places. `overview` also takes the camera back to the whole chart.
  const arrange = useCallback((cy: cytoscape.Core, id: string | null, { duration = 600, overview = false } = {}) => {
    window.clearTimeout(resizeTimerRef.current)
    syncViewportSize(cy) // the details pane may have just opened or closed
    const rings = currentRingDataRef.current
    const around = id && cy.getElementById(id).length
      ? arrangeAround(id, currentTierMapRef.current, rings, { width: cy.width(), height: cy.height() })
      : null
    moveNodes(cy, around?.places ?? basePlaces(rings), duration)

    const camera = around?.camera ?? (overview ? { zoom: DEFAULT_ZOOM, centre: { x: 0, y: 0 } } : null)
    if (!camera) return
    const { zoom, centre } = camera
    cy.stop()
    cy.animate(
      { zoom, pan: { x: cy.width() / 2 - centre.x * zoom, y: cy.height() / 2 - centre.y * zoom } },
      { duration, easing: 'ease-in-out-quad' },
    )
  }, [moveNodes, syncViewportSize])

  const handleReCentre = () => {
    const cy = cyRef.current
    if (!cy) return
    pinnedIdRef.current = null
    highlightNode(cy, null, false)
    arrange(cy, null, { overview: true })
    onDeselect()
    onReset?.()
  }

  const handleRandom = () => {
    const all = Object.values(govElements)
    if (!all.length) return
    const pick = all[Math.floor(Math.random() * all.length)]
    onSelectElement(pick.id)
  }

  const highlightNode = useCallback((cy: cytoscape.Core, hoveredId: string | null, _pinned: boolean) => {
    if (!hoveredId) {
      // Restore everything
      labelIdsRef.current = null
      cy.nodes().removeStyle('opacity z-index border-width')
      cy.edges().removeStyle('opacity line-color target-arrow-color width z-index')
      return
    }

    // Highlight the node, its full ancestor chain and its direct children
    // (not grandchildren — keeps the view readable)
    const { ancestors, children } = getLinked(hoveredId)
    const highlight = new Set<string>([hoveredId, ...ancestors, ...children])
    labelIdsRef.current = [...highlight]

    const previewedId = previewedElementIdRef.current
    cy.nodes().forEach((n: any) => {
      const nid = n.id()
      if (highlight.has(nid)) {
        const isHovered = nid === hoveredId
        n.style({
          'opacity': 1,
          'z-index': isHovered ? 9999 : 100,
          'border-width': isHovered ? '3px' : '2px',
        })
      } else if (previewedId && nid === previewedId) {
        // Previewed node: keep fully visible so fv-previewed class shows through
        n.style({ 'opacity': 1, 'z-index': 450 })
      } else {
        n.style({ 'opacity': 0.12, 'z-index': 0 })
      }
    })

    cy.edges().forEach((e: any) => {
      const src = e.source().id()
      const tgt = e.target().id()
      if (highlight.has(src) && highlight.has(tgt)) {
        e.style({ 'opacity': 1, 'line-color': chartTheme(darkModeRef.current).highlightedEdge, 'target-arrow-color': chartTheme(darkModeRef.current).highlightedEdge, 'width': '2px', 'z-index': 200 })
      } else {
        e.style({ 'opacity': 0.04 })
      }
    })
  }, [])

  // Apply the highlight filter state (used both on filter change and on mouseout)
  const applyHighlightFilter = useCallback((cy: cytoscape.Core, ids: string[]) => {
    const idSet = new Set(ids)
    labelIdsRef.current = ids
    // Keep the selected node visible even when it isn't a match
    if (selectedElementIdRef.current) idSet.add(selectedElementIdRef.current)
    cy.nodes().forEach((n: any) => {
      const nid = n.id()
      if (idSet.has(nid)) {
        n.style({ 'opacity': 1, 'z-index': 100, 'border-width': '2px' })
      } else {
        n.style({ 'opacity': 0.07, 'z-index': 0 })
      }
    })
    // Show edges where both endpoints are in the filter set
    cy.edges().forEach((e: any) => {
      if (idSet.has(e.source().id()) && idSet.has(e.target().id())) {
        e.style({ 'opacity': 0.4, 'line-color': '', 'target-arrow-color': '', 'width': '' })
      } else {
        e.style({ 'opacity': 0.03 })
      }
    })
  }, [])

  // Return to the resting state: search matches, the pinned element, or everything
  const restoreHighlight = useCallback((cy: cytoscape.Core) => {
    if (searchActiveRef.current && highlightIdsRef.current !== null) {
      applyHighlightFilter(cy, highlightIdsRef.current)
    } else if (pinnedIdRef.current) {
      highlightNode(cy, pinnedIdRef.current, true)
    } else {
      highlightNode(cy, null, false)
    }
  }, [highlightNode, applyHighlightFilter])

  useEffect(() => {
    if (!containerRef.current) return
    if (cyRef.current) return // Already initialised — don't re-build

    // Build all nodes
    const elements: cytoscape.ElementDefinition[] = []

    for (const el of Object.values(govElements)) {
      if (el.category === 'group') continue // Skip group nodes — too abstract at full scale
      const pos = nodePositions.get(el.id) ?? { x: 0, y: 0 }
      const color = getElementColor(el.category, el.subtype)
      elements.push({
        data: {
          id: el.id,
          category: el.category,
          subtype: el.subtype,
          color,
        },
        position: pos,
      })
    }

    // Build all edges
    for (const el of Object.values(govElements)) {
      if (el.category === 'group') continue
      for (const pid of el.parentIds) {
        if (govElements[pid] && govElements[pid].category !== 'group') {
          elements.push({
            data: {
              id: `${pid}-${el.id}`,
              source: pid,
              target: el.id,
            },
          })
        }
      }
      for (const pid of el.secondaryParentIds ?? []) {
        if (govElements[pid] && govElements[pid].category !== 'group') {
          elements.push({
            data: {
              id: `${pid}-${el.id}-sec`,
              source: pid,
              target: el.id,
              secondary: 1,
            },
          })
        }
      }
    }

    const NODE_SIZE = 22

    cyRef.current = cytoscape({
      container: containerRef.current,
      elements,
      style: [
        {
          selector: 'node',
          style: {
            'width': `${NODE_SIZE}px`,
            'height': `${NODE_SIZE}px`,
            'background-color': 'data(color)',
            'border-width': '1.5px',
            'opacity': 0.85,
            'z-index': 1,
          } as any,
        },
        ...elementNodeStyles(NODE_SIZE),
        // Previewed node indicator (mobile: tapped but not yet selected)
        {
          selector: 'node.fv-previewed',
          style: {
            'border-width': '3px',
            'border-color': CHART_COLOURS.previewed,
            'opacity': 1,
            'z-index': 450,
          } as any,
        },
        // Selected node indicator
        {
          selector: 'node.fv-selected',
          style: {
            'border-width': '4px',
            'border-color': CHART_COLOURS.selected,
            'opacity': 1,
            'z-index': 500,
          } as any,
        },
        // Edges
        {
          selector: 'edge',
          style: {
            'width': '1px',
            'line-color': chartTheme(darkMode).edge,
            'target-arrow-color': chartTheme(darkMode).edge,
            'target-arrow-shape': 'triangle',
            'curve-style': 'bezier',
            'opacity': 0.3,
          } as any,
        },
        {
          selector: 'edge[secondary = 1]',
          style: {
            'line-style': 'dashed',
            'line-dash-pattern': [4, 3],
            'opacity': 0.18,
          } as any,
        },
      ],
      layout: { name: 'preset' },
      minZoom: 0.02,
      maxZoom: 3,
    })

    // Centre on PM initially
    const pmNode = cyRef.current.getElementById('pm')
    if (pmNode.length) {
      cyRef.current.center(pmNode)
      cyRef.current.zoom({ level: DEFAULT_ZOOM, position: pmNode.position() })
    }

    viewportSizeRef.current = { width: cyRef.current.width(), height: cyRef.current.height() }
    const resizeObserver = new ResizeObserver(() => {
      if (!cyRef.current) return
      const cy = cyRef.current
      syncViewportSize(cy)
      // The arrangement depends on the space available, so fit it again once the size settles
      const id = selectedElementIdRef.current
      if (id) {
        window.clearTimeout(resizeTimerRef.current)
        const remaining = movementRef.current.endsAt - performance.now()
        resizeTimerRef.current = window.setTimeout(() => {
          if (cyRef.current && selectedElementIdRef.current === id) arrange(cyRef.current, id, { duration: Math.max(250, remaining) })
        }, 80)
      }
      drawLabels()
    })
    resizeObserver.observe(containerRef.current)
    cyRef.current.on('render', drawLabels)

    // Hover: highlight connected neighbourhood
    cyRef.current.on('mouseover', 'node', (event: any) => {
      const cy = cyRef.current
      if (!cy) return
      const hid = event.target.id()
      if (pinnedIdRef.current && pinnedIdRef.current !== hid) {
        highlightNode(cy, hid, false)
      } else if (!pinnedIdRef.current) {
        highlightNode(cy, hid, false)
      }
      if (tooltipRef.current) {
        tooltipRef.current.textContent = govElements[hid]?.name ?? hid
        tooltipRef.current.style.display = 'block'
      }
      tooltipActiveRef.current = true
    })

    cyRef.current.on('mouseout', 'node', () => {
      const cy = cyRef.current
      if (!cy) return
      // Restore to filter state if active, otherwise to pinned/clear state
      restoreHighlight(cy)
      if (tooltipRef.current) tooltipRef.current.style.display = 'none'
      tooltipActiveRef.current = false
    })

    // Tap: on mobile, just preview (chip shows name); on desktop, select + pin + arrange
    cyRef.current.on('tap', 'node', (event: any) => {
      const cy = cyRef.current
      if (!cy) return
      const hid = event.target.id()
      if (isMobileRef.current) {
        onSelectElement(hid)
      } else {
        pinnedIdRef.current = hid
        searchActiveRef.current = false
        highlightNode(cy, hid, true)
        onSelectElement(hid) // arrangement and camera follow from the selectedElementId effect
      }
    })

    // Click on background: deselect, which returns the rings to their regular places
    cyRef.current.on('tap', (event: any) => {
      if (event.target === cyRef.current) {
        pinnedIdRef.current = null
        searchActiveRef.current = highlightIdsRef.current !== null
        restoreHighlight(cyRef.current!)
        onDeselect()
      }
    })

    return () => {
      resizeObserver.disconnect()
      window.clearTimeout(resizeTimerRef.current)
      cancelAnimationFrame(movementRef.current.frame)
      if (cyRef.current) {
        cyRef.current.destroy()
        cyRef.current = null
      }
    }
  }, [onSelectElement, onDeselect, highlightNode, restoreHighlight, syncViewportSize, arrange, drawLabels])

  // Update edge and label colours when dark mode toggles
  useEffect(() => {
    const changed = darkModeRef.current !== darkMode
    darkModeRef.current = darkMode
    drawLabels()
    const cy = cyRef.current
    if (!cy) return
    cy.style()
      .selector('edge')
      .style({
        'line-color': chartTheme(darkMode).edge,
        'target-arrow-color': chartTheme(darkMode).edge,
      })
      .update()
    if (changed) restoreHighlight(cy) // recolour the lines that are highlighted now
  }, [darkMode, drawLabels, restoreHighlight])

  useEffect(() => { isMobileRef.current = isMobile }, [isMobile])
  // Declared before the effects below so they (and applyHighlightFilter) read the current selection
  useEffect(() => { selectedElementIdRef.current = selectedElementId }, [selectedElementId])

  // Search pane highlight: when highlightIds is set, dim everything else and show
  // those nodes at full opacity with their labels — no edges shown between them.
  useEffect(() => {
    const cy = cyRef.current
    if (!cy) return

    searchActiveRef.current = highlightIds !== null
    highlightIdsRef.current = highlightIds

    restoreHighlight(cy)
  }, [highlightIds, restoreHighlight])

  // Jurisdiction filter: deselect if the selected element is not in the filtered set.
  // Kept separate so it doesn't cause the graph-restructure effect below to re-run.
  useEffect(() => {
    if (jurisdictionIds !== null && selectedElementId && !jurisdictionIds.includes(selectedElementId)) {
      onDeselect()
    }
  }, [jurisdictionIds, selectedElementId, onDeselect])

  // Jurisdiction filter: remove non-matching nodes entirely and recompute ring layout.
  // Depends only on jurisdictionIds so that deselection above cannot cause a spurious re-run
  // that would overwrite removedElementsRef with an empty collection.
  useEffect(() => {
    const cy = cyRef.current
    if (!cy) return

    // Lay out the new set of rings, around the selection if there still is one.
    // Re-added nodes need a tick before they can be moved.
    const layOut = () => setTimeout(() => {
      if (cyRef.current) arrange(cyRef.current, selectedElementIdRef.current, { duration: 350 })
    }, 0)

    // Restore any previously removed nodes before computing the new layout
    if (removedElementsRef.current) {
      cy.add(removedElementsRef.current)
      removedElementsRef.current = null
    }

    if (jurisdictionIds === null) {
      jurisdictionActiveRef.current = false
      currentTierMapRef.current = tierMap
      currentRingDataRef.current = ringData
      layOut()
      return
    }

    jurisdictionActiveRef.current = true

    // Remove non-matching nodes (connected edges are auto-removed by Cytoscape)
    const idSet = new Set(jurisdictionIds)
    const toRemove = cy.nodes().filter((n: any) => !idSet.has(n.id()))
    removedElementsRef.current = toRemove.remove()

    // Recompute ring layout for the remaining subset
    const filteredTiers = computeTiers(idSet)
    const { rings: filteredRings } = buildPositions(filteredTiers)

    // Store filtered ring data so arrange uses the correct layout
    currentTierMapRef.current = filteredTiers
    currentRingDataRef.current = filteredRings
    layOut()

  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jurisdictionIds])

  // Previewed element highlight (mobile: tapped node before "Select")
  useEffect(() => {
    const cy = cyRef.current
    if (!cy) return
    // Clear previous preview class
    if (prevPreviewedIdRef.current) {
      cy.getElementById(prevPreviewedIdRef.current).removeClass('fv-previewed')
    }
    // Apply to new previewed node (skip if it's the selected node — fv-selected handles that)
    if (previewedElementId && previewedElementId !== selectedElementId) {
      cy.getElementById(previewedElementId).addClass('fv-previewed')
    }
    prevPreviewedIdRef.current = previewedElementId
    previewedElementIdRef.current = previewedElementId

    // Refresh highlight so the newly-previewed node is treated as fully visible
    restoreHighlight(cy)
  }, [previewedElementId, selectedElementId, restoreHighlight])

  // When selectedElementId changes, update the selection indicator and arrange the rings
  useEffect(() => {
    const cy = cyRef.current
    if (!cy) return

    // Clear previous selection indicator
    if (prevSelectedIdRef.current && prevSelectedIdRef.current !== selectedElementId) {
      cy.getElementById(prevSelectedIdRef.current).removeClass('fv-selected')
    }

    // Nothing selected, or something the chart doesn't show (a group)
    if (!selectedElementId || !cy.getElementById(selectedElementId).length) {
      if (prevSelectedIdRef.current) arrange(cy, null, { overview: true })
      prevSelectedIdRef.current = null
      pinnedIdRef.current = null
      searchActiveRef.current = highlightIdsRef.current !== null
      restoreHighlight(cy)
      return
    }

    // Apply selection indicator
    cy.getElementById(selectedElementId).addClass('fv-selected')
    prevSelectedIdRef.current = selectedElementId

    pinnedIdRef.current = selectedElementId
    searchActiveRef.current = false
    highlightNode(cy, selectedElementId, true)
    arrange(cy, selectedElementId)
  }, [selectedElementId, highlightNode, restoreHighlight, arrange])

  const handleMouseMove = (e: React.MouseEvent) => {
    if (tooltipActiveRef.current && tooltipRef.current) {
      tooltipRef.current.style.left = `${e.clientX + 14}px`
      tooltipRef.current.style.top = `${e.clientY + 14}px`
    }
  }

  return (
    <div
      className="chart-view"
      onMouseMove={handleMouseMove}
    >
      <div ref={containerRef} className="chart-canvas" />
      <canvas ref={labelCanvasRef} className="full-view-labels" aria-hidden="true" />
      <div className="chart-buttons">
        <button className="chart-btn chart-btn-icon" onClick={handleRandom} title="Random element" aria-label="Random element">⚄</button>
        <button className="chart-btn chart-btn-icon" onClick={handleReCentre} title="Re-centre on PM" aria-label="Re-centre on PM">↺</button>
      </div>
      <div className="chart-hint">{isMobile ? 'Tap to preview · Drag to move · Pinch to zoom' : 'Hover to explore · Click to select · Scroll to zoom'}</div>
      <div
        ref={tooltipRef}
        className="tooltip tooltip-cursor"
        style={{ display: 'none' }}
      />
    </div>
  )
}
