import type cytoscape from 'cytoscape'

// Chart labels are drawn on a canvas above Cytoscape rather than as node labels, so they
// stay a readable size at any zoom and can be skipped where they would overlap.

export interface GraphLabel {
  id: string
  text: string
  emphasis?: boolean  // larger, on a solid background (selected / previewed / hovered node)
}

interface Box { x1: number; y1: number; x2: number; y2: number }

const FONT = "'Segoe UI', system-ui, -apple-system, sans-serif"
const overlaps = (a: Box, b: Box) => a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line)
      line = word
    } else {
      line = next
    }
  }
  lines.push(line)
  if (lines.length <= maxLines) return lines
  const kept = lines.slice(0, maxLines)
  kept[maxLines - 1] += '…'
  return kept
}

/** Draw labels in priority order (earliest wins), placed outward from the graph's centre (0, 0). */
export function drawGraphLabels(
  cy: cytoscape.Core,
  canvas: HTMLCanvasElement,
  labels: GraphLabel[],
  darkMode: boolean,
) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  const dpr = window.devicePixelRatio || 1
  const pixelWidth = Math.round(width * dpr)
  const pixelHeight = Math.round(height * dpr)
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth
    canvas.height = pixelHeight
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'

  const zoom = cy.zoom()
  const placed: Box[] = []

  for (const { id, text, emphasis } of labels) {
    const node = cy.getElementById(id)
    if (!node.length) continue
    const p = node.renderedPosition()
    if (p.x < 0 || p.x > width || p.y < 0 || p.y > height) continue

    const size = emphasis ? 13 : 11
    const lineHeight = size + 3
    ctx.font = `600 ${size}px ${FONT}`
    const lines = wrapText(ctx, text, emphasis ? 210 : 140, emphasis ? 3 : 2)
    const w = Math.max(...lines.map(l => ctx.measureText(l).width))
    const h = lines.length * lineHeight

    // Direction pointing away from the centre of the rings (the PM's label goes below)
    const m = node.position()
    const r = Math.hypot(m.x, m.y)
    const ux = r > 1 ? m.x / r : 0
    const uy = r > 1 ? m.y / r : 1
    const centred = Math.abs(ux) < 0.35
    const gap = (node.width() / 2) * zoom + 5

    // Try next to the node first, then progressively further out, then on the inner side
    for (const [dir, row] of [[1, 0], [1, 1], [1, 2], [1, 3], [-1, 0], [-1, 1]]) {
      const offset = (gap + row * lineHeight) * dir
      const ax = p.x + ux * offset
      const ay = p.y + uy * offset
      const cx = centred ? ax : ax + Math.sign(ux * dir) * (w / 2)
      const top = ay + (uy * dir * h) / 2 - h / 2
      const box = { x1: cx - w / 2 - 3, y1: top - 1, x2: cx + w / 2 + 3, y2: top + h + 1 }
      if (placed.some(b => overlaps(box, b))) continue
      placed.push(box)

      // Tie the label back to its node when it had to be moved away from it
      if (row > 0) {
        ctx.strokeStyle = darkMode ? '#8b949e' : '#777'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(p.x + ux * dir * (gap - 4), p.y + uy * dir * (gap - 4))
        ctx.lineTo(ax, ay)
        ctx.stroke()
      }

      ctx.textAlign = 'center'
      if (emphasis) {
        ctx.fillStyle = darkMode ? 'rgba(22, 27, 34, 0.95)' : 'rgba(255, 255, 255, 0.95)'
        ctx.beginPath()
        ctx.rect(box.x1 - 2, box.y1 - 1, box.x2 - box.x1 + 4, box.y2 - box.y1 + 2)
        ctx.fill()
      }
      lines.forEach((line, i) => {
        const y = top + lineHeight * (i + 0.5)
        ctx.strokeStyle = darkMode ? '#0d1117' : '#ffffff'
        ctx.lineWidth = 3
        if (!emphasis) ctx.strokeText(line, cx, y)
        ctx.fillStyle = darkMode ? '#e6edf3' : '#1a1a1a'
        ctx.fillText(line, cx, y)
      })
      break
    }
  }
}
