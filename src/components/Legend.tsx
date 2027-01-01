import { ELEMENT_STYLES } from '../utils/colors'
import ElementShape from './ElementShape'
import './Legend.css'

// Reading order within each section; two-column sections fill left to right
const SECTIONS = [
  { heading: 'Officials', category: 'official', twoColumns: true, subtypes: ['prime-minister', 'civil-servant', 'cabinet-minister', 'independent', 'junior-minister'] },
  { heading: 'Departments', category: 'department', subtypes: ['ministerial', 'division-directorate', 'non-ministerial', 'agency'] },
  { heading: 'Public Bodies', category: 'body', twoColumns: true, subtypes: ['executive-ndpb', 'public-corporation', 'advisory-ndpb', 'royal-charter-body', 'tribunal', 'other'] },
]
const GROUPS = { heading: 'Groups', category: 'group', twoColumns: false, subtypes: ['cabinet'] }

interface LegendProps {
  showGroups: boolean
  onOpenCategory: (category: string, subtype: string) => void
}

export default function Legend({ showGroups, onOpenCategory }: LegendProps) {
  return (
    <div className="legend">
      {[...SECTIONS, ...(showGroups ? [GROUPS] : [])].map(({ heading, category, twoColumns, subtypes }) => (
        <div key={category} className={`legend-section${twoColumns ? ' legend-section-two-col' : ''}`}>
          <h4 className="section-label">{heading}</h4>
          {subtypes.map(subtype => (
            <button key={subtype} type="button" className="legend-item" onClick={() => onOpenCategory(category, subtype)}>
              <ElementShape category={category} subtype={subtype} size={18} outlined />
              <span aria-hidden="true">{ELEMENT_STYLES[category][subtype].emoji}</span>
              {ELEMENT_STYLES[category][subtype].label}
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}
