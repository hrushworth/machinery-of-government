import { getElementStyle, type ElementShape as Shape } from '../utils/colors'

const polygon = (sides: number) => Array.from({ length: sides }, (_, i) => {
  // Flat-sided shapes (octagon) start half a step round, as Cytoscape draws them
  const a = Math.PI * (-0.5 + (2 * i + (sides % 2 === 0 ? 1 : 0)) / sides)
  return `${(8 + 7 * Math.cos(a)).toFixed(2)},${(8 + 7 * Math.sin(a)).toFixed(2)}`
}).join(' ')

const SHAPES: Record<Shape, React.ReactNode> = {
  circle: <circle cx="8" cy="8" r="6.5" />,
  heptagon: <polygon points={polygon(7)} />,
  octagon: <polygon points={polygon(8)} />,
  square: <rect x="2" y="2" width="12" height="12" />,
  'rounded-square': <rect x="2" y="2" width="12" height="12" rx="3.5" />,
  diamond: <polygon points="8,1 15,8 8,15 1,8" />,
  parallelogram: <polygon points="1,3 11,3 15,13 5,13" />,
}

interface ElementShapeProps {
  category: string
  subtype: string
  size?: number
  /** Pale fill with a coloured outline, as used in the legend */
  outlined?: boolean
  /** Overrides the element's own colour, e.g. on a selected pill */
  colour?: string
}

/** Small icon in the same shape and colour the charts use for this type of element */
export default function ElementShape({ category, subtype, size = 14, outlined, colour }: ElementShapeProps) {
  const { fill, border, shape } = getElementStyle(category, subtype)
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill={outlined ? `color-mix(in srgb, ${fill} 45%, white)` : colour ?? fill}
      stroke={outlined ? border : 'none'}
      strokeWidth="1.5"
      strokeLinejoin="round"
      style={{ flexShrink: 0 }}
      aria-hidden="true"
    >
      {SHAPES[shape]}
    </svg>
  )
}
