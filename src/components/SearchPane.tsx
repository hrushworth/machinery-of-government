import { useState, useRef, useEffect, useMemo } from 'react'
import { govElements, tagDefinitions } from '../data/elements'
import { getElementColor, getElementStyle } from '../utils/colors'
import ElementShape from './ElementShape'
import { searchElements } from '../utils/search'
import './SearchPane.css'

interface SearchPaneProps {
  onSelectElement: (id: string) => void
  onClose: () => void
  onResultsChange?: (ids: string[] | null) => void  // null = nothing searched for
}

// ── Subtype filter data ───────────────────────────────────────────────────────
const subtypeGroups = [
  {
    heading: 'Officials',
    items: [
      { category: 'official', subtype: 'prime-minister',   label: 'Prime Minister' },
      { category: 'official', subtype: 'cabinet-minister', label: 'Cabinet Minister' },
      { category: 'official', subtype: 'junior-minister',  label: 'Junior Minister' },
      { category: 'official', subtype: 'civil-servant',    label: 'Civil Servant' },
      { category: 'official', subtype: 'independent',      label: 'Independent Official' },
    ],
  },
  {
    heading: 'Departments',
    items: [
      { category: 'department', subtype: 'ministerial',          label: 'Ministerial Dept' },
      { category: 'department', subtype: 'non-ministerial',      label: 'Non-Ministerial Dept' },
      { category: 'department', subtype: 'agency',               label: 'Executive Agency' },
      { category: 'department', subtype: 'division-directorate', label: 'Division / Directorate' },
    ],
  },
  {
    heading: 'Public Bodies',
    items: [
      { category: 'body', subtype: 'executive-ndpb',     label: 'Executive NDPB' },
      { category: 'body', subtype: 'advisory-ndpb',      label: 'Advisory NDPB' },
      { category: 'body', subtype: 'tribunal',           label: 'Tribunal' },
      { category: 'body', subtype: 'public-corporation', label: 'Public Corporation' },
      { category: 'body', subtype: 'royal-charter-body', label: 'Royal Charter Body' },
      { category: 'body', subtype: 'other',              label: 'Other Body' },
    ],
  },
  {
    heading: 'Groups',
    items: [
      { category: 'group', subtype: 'cabinet', label: 'Cabinet' },
    ],
  },
]

export default function SearchPane({ onSelectElement, onClose, onResultsChange }: SearchPaneProps) {
  const [query, setQuery] = useState('')
  const [activeTagIds, setActiveTagIds] = useState<Set<string>>(new Set())
  const [activeSubtypes, setActiveSubtypes] = useState<Set<string>>(new Set())
  const [categoryOpen, setCategoryOpen] = useState(false)
  const [typeTagsOpen, setTypeTagsOpen] = useState(false)
  const [sectorTagsOpen, setSectorTagsOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const resultsRef = useRef<HTMLDivElement>(null)

  useEffect(() => { inputRef.current?.focus() }, [])

  const allElements = Object.values(govElements)
  const allTags = Object.values(tagDefinitions)
  const typeTags  = allTags.filter(t => t.tagCategory === 'type').sort((a, b) => a.label.localeCompare(b.label))
  const sectorTags = allTags.filter(t => t.tagCategory === 'sector').sort((a, b) => a.label.localeCompare(b.label))

  const q = query.trim()

  const toggleTag = (tagId: string) =>
    setActiveTagIds(prev => { const n = new Set(prev); n.has(tagId) ? n.delete(tagId) : n.add(tagId); return n })

  const toggleSubtype = (key: string) =>
    setActiveSubtypes(prev => { const n = new Set(prev); n.has(key) ? n.delete(key) : n.add(key); return n })

  const clearAll = () => { setActiveTagIds(new Set()); setActiveSubtypes(new Set()) }

  const textMatches = useMemo(() => searchElements(q), [q])
  const matches = textMatches
    .filter(({ element: el }) => {
      const tagMatch = activeTagIds.size === 0 || [...activeTagIds].every(tid => el.tags?.includes(tid))
      const subtypeMatch = activeSubtypes.size === 0 || activeSubtypes.has(`${el.category}/${el.subtype}`)
      return tagMatch && subtypeMatch
    })
  const matchedElements = matches.map(m => m.element)

  const hasActiveFilter = q.length > 0 || activeTagIds.size > 0 || activeSubtypes.size > 0
  const noResults = hasActiveFilter && matchedElements.length === 0
  const totalActiveFilters = activeTagIds.size + activeSubtypes.size

  useEffect(() => {
    onResultsChange?.(hasActiveFilter ? matchedElements.map(el => el.id) : null)
  }, [hasActiveFilter, matchedElements.map(el => el.id).join(',')]) // eslint-disable-line react-hooks/exhaustive-deps

  // The best match is first, so start each new search from the top of the list
  useEffect(() => { resultsRef.current?.scrollTo({ top: 0 }) }, [q])

  // Arrow keys move between the search box and the results; Enter opens one
  const resultNodes = () => [...(resultsRef.current?.querySelectorAll<HTMLElement>('.search-result-item') ?? [])]
  const handleInputKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      resultNodes()[0]?.focus()
    } else if (e.key === 'Enter' && hasActiveFilter && matchedElements.length > 0) {
      onSelectElement(matchedElements[0].id)
    }
  }
  const handleResultKeyDown = (e: React.KeyboardEvent<HTMLElement>, id: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onSelectElement(id)
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const nodes = resultNodes()
      const next = nodes.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)
      if (next < 0) inputRef.current?.focus()
      else nodes[next]?.focus()
    }
  }

  return (
    <div className="search-pane">
      <div className="search-sticky">
        <div className="element-header">
          <div className="header-content"><h2>Search</h2></div>
          <button className="close-button-header" onClick={onClose} aria-label="Close search pane">✕</button>
        </div>
        <div className="search-input-wrapper">
          <input
            ref={inputRef}
            type="text"
            className="search-input"
            placeholder="Name, person or topic…"
            aria-label="Search by name, person or topic"
            onKeyDown={handleInputKeyDown}
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="search-input-clear"
              onClick={() => { setQuery(''); inputRef.current?.focus() }}
              aria-label="Clear search text"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      <div className="search-results" ref={resultsRef}>

        {/* ── Category filter ─────────────────────────────────────────────── */}
        <div className="search-filter-section">
          <button
            className={`section-label search-filter-header${activeSubtypes.size > 0 ? ' search-filter-header-active' : ''}`}
            onClick={() => setCategoryOpen(p => !p)}
            aria-expanded={categoryOpen}
          >
            <span>Category</span>
            {activeSubtypes.size > 0 && (
              <>
                <span className="count-badge">{activeSubtypes.size}</span>
                <button className="link-button search-clear" onClick={e => { e.stopPropagation(); setActiveSubtypes(new Set()) }}>
                  Clear
                </button>
              </>
            )}
            <span className={`filter-chevron${categoryOpen ? ' open' : ''}`}>▾</span>
          </button>

          {categoryOpen && (
            <div className="search-filter-content">
              {subtypeGroups.map(group => (
                <div key={group.heading} className="filter-subtype-group">
                  <div className="section-label">{group.heading}</div>
                  <div className="filter-pill-row">
                    {group.items.map(item => {
                      const key = `${item.category}/${item.subtype}`
                      const active = activeSubtypes.has(key)
                      const color = getElementColor(item.category, item.subtype)
                      return (
                        <button
                          key={key}
                          className={`pill${active ? ' pill-active' : ''}`}
                          style={{ '--pill-colour': color } as React.CSSProperties}
                          onClick={() => toggleSubtype(key)}
                          aria-pressed={active}
                        >
                          <ElementShape category={item.category} subtype={item.subtype} colour={active ? 'var(--button-text)' : undefined} />
                          <span>{getElementStyle(item.category, item.subtype).emoji} {item.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ── Type Tags filter ─────────────────────────────────────────────── */}
        <div className="search-filter-section">
          <button
            className={`section-label search-filter-header${activeTagIds.size > 0 && typeTags.some(t => activeTagIds.has(t.id)) ? ' search-filter-header-active' : ''}`}
            onClick={() => setTypeTagsOpen(p => !p)}
            aria-expanded={typeTagsOpen}
          >
            <span>Type Tags</span>
            {typeTags.filter(t => activeTagIds.has(t.id)).length > 0 && (
              <>
                <span className="count-badge">{typeTags.filter(t => activeTagIds.has(t.id)).length}</span>
                <button className="link-button search-clear" onClick={e => {
                  e.stopPropagation()
                  setActiveTagIds(prev => {
                    const n = new Set(prev)
                    typeTags.forEach(t => n.delete(t.id))
                    return n
                  })
                }}>Clear</button>
              </>
            )}
            <span className={`filter-chevron${typeTagsOpen ? ' open' : ''}`}>▾</span>
          </button>

          {typeTagsOpen && (
            <div className="search-filter-content">
              <div className="filter-pill-row">
                {typeTags.filter(tag => allElements.some(el => el.tags?.includes(tag.id))).map(tag => {
                  const count = allElements.filter(el => el.tags?.includes(tag.id)).length
                  const active = activeTagIds.has(tag.id)
                  return (
                    <button
                      key={tag.id}
                      className={`pill pill-filled${active ? ' pill-active' : ''}`}
                      style={{ '--pill-colour': tag.colour } as React.CSSProperties}
                      onClick={() => toggleTag(tag.id)}
                      aria-pressed={active}
                      title={`${count} element${count !== 1 ? 's' : ''}`}
                    >
                      {tag.label}
                      <span>{count}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        {/* ── Sector Tags filter ───────────────────────────────────────────── */}
        <div className="search-filter-section">
          <button
            className={`section-label search-filter-header${sectorTags.some(t => activeTagIds.has(t.id)) ? ' search-filter-header-active' : ''}`}
            onClick={() => setSectorTagsOpen(p => !p)}
            aria-expanded={sectorTagsOpen}
          >
            <span>Sector Tags</span>
            {sectorTags.filter(t => activeTagIds.has(t.id)).length > 0 && (
              <>
                <span className="count-badge">{sectorTags.filter(t => activeTagIds.has(t.id)).length}</span>
                <button className="link-button search-clear" onClick={e => {
                  e.stopPropagation()
                  setActiveTagIds(prev => {
                    const n = new Set(prev)
                    sectorTags.forEach(t => n.delete(t.id))
                    return n
                  })
                }}>Clear</button>
              </>
            )}
            <span className={`filter-chevron${sectorTagsOpen ? ' open' : ''}`}>▾</span>
          </button>

          {sectorTagsOpen && (
            <div className="search-filter-content">
              <div className="filter-pill-row">
                {sectorTags.filter(tag => allElements.some(el => el.tags?.includes(tag.id))).map(tag => {
                  const count = allElements.filter(el => el.tags?.includes(tag.id)).length
                  const active = activeTagIds.has(tag.id)
                  return (
                    <button
                      key={tag.id}
                      className={`pill${active ? ' pill-active' : ''}`}
                      style={{ '--pill-colour': tag.colour } as React.CSSProperties}
                      onClick={() => toggleTag(tag.id)}
                      aria-pressed={active}
                      title={`${count} element${count !== 1 ? 's' : ''}`}
                    >
                      {tag.label}
                      <span>{count}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        {/* ── Results ──────────────────────────────────────────────────────── */}
        {matchedElements.length > 0 && (
          <div className="search-section">
            <div className="section-label search-section-label">
              Elements{hasActiveFilter
                ? ` — ${matchedElements.length} result${matchedElements.length !== 1 ? 's' : ''}`
                : ` (${matchedElements.length})`}
              {totalActiveFilters > 0 && (
                <button className="link-button search-clear" onClick={clearAll}>Clear all</button>
              )}
            </div>
            {matches.map(({ element: el, reason }) => {
              const color = getElementColor(el.category, el.subtype)
              return (
                <div
                  key={el.id}
                  className="list-card search-result-item"
                  onClick={() => onSelectElement(el.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => handleResultKeyDown(e, el.id)}
                  style={{ borderLeftColor: color }}
                >
                  <span className="item-type" aria-hidden="true">{getElementStyle(el.category, el.subtype).emoji}</span>
                  <span>
                    <span className="list-card-name">{el.name}</span>
                    {el.currentHolder && <span className="list-card-note">{el.currentHolder}</span>}
                    {reason && <span className="list-card-note">{reason}</span>}
                  </span>
                </div>
              )
            })}
          </div>
        )}

        {noResults && <div className="search-no-results">No results</div>}
      </div>
    </div>
  )
}
