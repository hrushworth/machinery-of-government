// Colours that carry meaning in the charts: element types, chart series and chart furniture.
// These are in TypeScript because Cytoscape and the canvas labels can't read CSS variables.
// Interface colours (text, surfaces, buttons …) are in src/styles/tokens.css.

export type ElementShape =
  | 'circle' | 'heptagon' | 'octagon' | 'square' | 'rounded-square' | 'diamond' | 'parallelogram'

export interface ElementStyle {
  label: string
  emoji: string
  fill: string
  border: string
  shape: ElementShape
}

// The one definition of how each type of element looks. The three charts, the legend and
// the icons in Search, Categories and the mobile selection bar are all drawn from it.
export const ELEMENT_STYLES: Record<string, Record<string, ElementStyle>> = {
  official: {
    'prime-minister':   { emoji: '👑', label: 'Prime Minister',       fill: '#7b0000', border: '#5c0000', shape: 'heptagon' },
    'cabinet-minister': { emoji: '🌟', label: 'Cabinet Minister',     fill: '#c0392b', border: '#922b21', shape: 'octagon' },
    'junior-minister':  { emoji: '👤', label: 'Junior Minister',      fill: '#f1948a', border: '#cd6155', shape: 'circle' },
    'civil-servant':    { emoji: '👤', label: 'Civil Servant',        fill: '#3498db', border: '#2980b9', shape: 'circle' },
    independent:        { emoji: '👤', label: 'Independent Official', fill: '#27ae60', border: '#229954', shape: 'circle' },
  },
  department: {
    ministerial:            { emoji: '🏛️', label: 'Ministerial Dept',     fill: '#e74c3c', border: '#c0392b', shape: 'square' },
    'division-directorate': { emoji: '⚙️', label: 'Division/Directorate', fill: '#e74c3c', border: '#c0392b', shape: 'rounded-square' },
    'non-ministerial':      { emoji: '🏛️', label: 'Non-Ministerial',      fill: '#2980b9', border: '#1f618d', shape: 'square' },
    agency:                 { emoji: '⚙️', label: 'Executive Agency',     fill: '#8e44ad', border: '#6c3483', shape: 'rounded-square' },
  },
  body: {
    'executive-ndpb':     { emoji: '📋', label: 'Executive NDPB',     fill: '#27ae60', border: '#1e8449', shape: 'diamond' },
    'advisory-ndpb':      { emoji: '💡', label: 'Advisory NDPB',      fill: '#f1c40f', border: '#b7950b', shape: 'diamond' },
    tribunal:             { emoji: '⚖️', label: 'Tribunal',           fill: '#d35400', border: '#a04000', shape: 'diamond' },
    'public-corporation': { emoji: '🏢', label: 'Public Corporation', fill: '#e67e22', border: '#af601a', shape: 'parallelogram' },
    'royal-charter-body': { emoji: '📜', label: 'Royal Charter Body', fill: '#8e44ad', border: '#6c3483', shape: 'parallelogram' },
    other:                { emoji: '🔗', label: 'Other Body',         fill: '#95a5a6', border: '#717d7e', shape: 'parallelogram' },
  },
  group: {
    cabinet:       { emoji: '⭐', label: 'Cabinet',     fill: '#c0392b', border: '#922b21', shape: 'square' },
    'other-group': { emoji: '⭐', label: 'Other Group', fill: '#8e44ad', border: '#6c3483', shape: 'square' },
  },
}

const UNKNOWN_STYLE: ElementStyle = { emoji: '🔗', label: 'Unknown', fill: '#95a5a6', border: '#717d7e', shape: 'circle' }

export const getElementStyle = (category: string, subtype: string): ElementStyle =>
  ELEMENT_STYLES[category]?.[subtype] ?? UNKNOWN_STYLE

export const getElementColor = (category: string, subtype: string): string =>
  getElementStyle(category, subtype).fill

const CYTOSCAPE_SHAPES: Record<ElementShape, string> = {
  circle: 'ellipse',
  heptagon: 'heptagon',
  octagon: 'octagon',
  square: 'rectangle',
  'rounded-square': 'roundrectangle',
  diamond: 'diamond',
  parallelogram: 'rhomboid',
}

/**
 * Cytoscape style rules giving every node its shape and border. Groups are left out because
 * each chart draws them differently. Pass nodeSize for charts whose nodes are small squares,
 * so parallelograms keep the legend's proportions.
 */
export function elementNodeStyles(nodeSize?: number): any[] {
  return Object.entries(ELEMENT_STYLES)
    .filter(([category]) => category !== 'group')
    .flatMap(([category, subtypes]) => Object.entries(subtypes).map(([subtype, { shape, border }]) => ({
      selector: `node[category="${category}"][subtype="${subtype}"]`,
      style: {
        'shape': CYTOSCAPE_SHAPES[shape],
        'border-color': border,
        ...(shape === 'parallelogram' && nodeSize && { 'height': `${nodeSize * 0.75}px` }),
        ...(shape === 'rounded-square' && !nodeSize && { 'corner-radius': '20px' }),
      },
    })))
}

// Chart furniture. Values that change with dark mode come from chartTheme().
export const CHART_COLOURS = {
  selected: '#f39c12',
  previewed: '#2980b9',
  focusEdge: '#bdc3c7',
  focusEdgeArrow: '#95a5a6',
  nodeText: '#333333', // sits on coloured nodes, which don't change with dark mode
  nodeTextBackground: '#ffffff',
}

export const chartTheme = (darkMode: boolean) => darkMode
  ? { edge: '#555555', highlightedEdge: '#adb8c4', label: '#e6edf3', labelOutline: '#0d1117', labelBox: 'rgba(22, 27, 34, 0.95)', labelLeader: '#8b949e' }
  : { edge: '#aaaaaa', highlightedEdge: '#333333', label: '#1a1a1a', labelOutline: '#ffffff', labelBox: 'rgba(255, 255, 255, 0.95)', labelLeader: '#777777' }

// Pie slices, in order of use. Small slices are grouped into a grey "Other".
export const SERIES_COLOURS = [
  '#2980b9', '#27ae60', '#e67e22', '#8e44ad', '#c0392b',
  '#16a085', '#d35400', '#f39c12', '#1abc9c', '#e91e63',
  '#5d6d7e', '#7f8c8d', '#6c3483', '#1a5276', '#1e8449',
  '#784212', '#117a65', '#943126', '#1f618d', '#b7950b',
]
export const SERIES_OTHER = '#bdc3c7'
