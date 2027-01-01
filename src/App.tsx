import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import OrgChart from './components/OrgChart'
import FullView from './components/FullView'
import GravityView from './components/GravityView'
import ElementDetails from './components/ElementDetails'
import CategoryInfo from './components/CategoryInfo'
import TagInfo from './components/TagInfo'
import SearchPane from './components/SearchPane'
import InfoPane from './components/InfoPane'
import CategoriesPane from './components/CategoriesPane'
import { govElements } from './data/elements'
import type { Jurisdiction } from './data/jurisdictions'
import { elementMatchesJurisdiction, jurisdictionInfo } from './data/jurisdictions'
import { buildUrlSearch, matchesTerritory, parseUrlState, type DetailTab, type ViewMode } from './utils/urlState'
import JurisdictionFilter from './components/JurisdictionFilter'
import PaneResizer from './components/PaneResizer'
import ElementShape from './components/ElementShape'
import Legend from './components/Legend'
import './App.css'

type PaneKey = 'category' | 'element' | 'search' | 'info' | 'categories'
const APP_TITLE = 'Machinery of Government'

const VIEW_OPTIONS: { mode: ViewMode; label: string; title: string }[] = [
  { mode: 'radial', label: 'Radial', title: 'Radial view: the whole of government in rings' },
  { mode: 'gravity', label: 'Gravity', title: 'Gravity view (experimental)' },
  { mode: 'focus', label: 'Focus', title: 'Focus view: the selected element and its relations' },
]

function App() {
  const [initial] = useState(() => parseUrlState(window.location.search))
  const [selectedElementId, setSelectedElementId] = useState<string | null>(initial.elementId)
  const [elementPaneVisible, setElementPaneVisible] = useState(initial.elementId !== null)
  const [detailTab, setDetailTab] = useState<DetailTab>(initial.tab)
  const [selectedCategory, setSelectedCategory] = useState<{ category: string; subtype: string } | null>(null)
  const [selectedTagId, setSelectedTagId] = useState<string | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const [viewMode, setViewMode] = useState<ViewMode>(initial.view)
  // Dark mode follows the device setting until the button is used, which then wins for the
  // rest of the visit. Nothing is stored on the visitor's device.
  const [deviceDark, setDeviceDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)
  const [darkOverride, setDarkOverride] = useState<boolean | null>(null)
  const darkMode = darkOverride ?? deviceDark
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const handler = (e: MediaQueryListEvent) => setDeviceDark(e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])
  const [legendVisible, setLegendVisible] = useState(true)
  const [previewedElementId, setPreviewedElementId] = useState<string | null>(initial.elementId)
  const [searchHighlightIds, setSearchHighlightIds] = useState<string[] | null>(null)
  const [jurisdictionFilter, setJurisdictionFilter] = useState<Jurisdiction | null>(initial.territory)
  const [jurisdictionPanelOpen, setJurisdictionPanelOpen] = useState(false)

  const jurisdictionHighlightIds = useMemo(() =>
    jurisdictionFilter
      ? Object.values(govElements)
          .filter(el => elementMatchesJurisdiction(el.jurisdictions, jurisdictionFilter))
          .map(el => el.id)
      : null
  , [jurisdictionFilter])

  // Mobile detection — only touch devices, not narrow desktop windows
  const [isMobile, setIsMobile] = useState(() => window.matchMedia('(max-width: 768px) and (pointer: coarse)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px) and (pointer: coarse)')
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])

  // User-resized side pane widths for this visit (desktop only); absent key = CSS default width
  const [paneWidths, setPaneWidths] = useState<Partial<Record<PaneKey, number>>>({})

  const paneStyle = (key: PaneKey) =>
    paneWidths[key] ? { '--pane-width': `${paneWidths[key]}px` } as React.CSSProperties : undefined

  const paneResizer = (key: PaneKey, edge: 'left' | 'right', order: number, label: string) => !isMobile && (
    <PaneResizer
      edge={edge}
      order={order}
      label={label}
      onResize={(w) => setPaneWidths(p => ({ ...p, [key]: w }))}
      onReset={() => setPaneWidths(p => { const next = { ...p }; delete next[key]; return next })}
    />
  )

  // Bottom sheet state: 'closed' | 'partial' | 'full'
  type SheetState = 'closed' | 'partial' | 'full'
  const [sheetState, setSheetState] = useState<SheetState>(initial.elementId ? 'partial' : 'closed')

  // Drag gesture state for bottom sheet
  const sheetRef = useRef<HTMLDivElement>(null)
  const dragStartY = useRef(0)
  const dragStartTranslate = useRef(0)
  const isDragging = useRef(false)

  // Mobile: only one pane may be open at a time — closing the others when a new one opens
  const closeOtherMobilePanes = useCallback(() => {
    setSearchOpen(false)
    setInfoOpen(false)
    setCategoriesOpen(false)
    setSelectedCategory(null)
    setSelectedTagId(null)
  }, [])

  const selectElement = useCallback((id: string, direct = false) => {
    if (isMobile && !direct) {
      // On mobile: just preview — chip shows the name, no chart update yet
      setPreviewedElementId(id)
    } else {
      setSelectedElementId(id)
      setPreviewedElementId(id)
      // Opening something the territory filter is hiding clears the filter so it can be shown
      setJurisdictionFilter(t => t && !matchesTerritory(id, t) ? null : t)
      if (!isMobile) {
        setElementPaneVisible(true)
      } else {
        // On mobile, a direct selection (e.g. from search/categories) opens the pane full screen
        closeOtherMobilePanes()
        setElementPaneVisible(true)
        setSheetState('full')
      }
    }
  }, [isMobile, closeOtherMobilePanes])

  const deselectElement = useCallback(() => {
    setSelectedElementId(null)
    setElementPaneVisible(false)
    setPreviewedElementId(null)
  }, [])

  // Choosing a territory that excludes the selected element deselects it in the same step,
  // so the address bar never records a combination that can't be shown
  const changeTerritory = (territory: Jurisdiction | null) => {
    setJurisdictionFilter(territory)
    if (territory && selectedElementId && !matchesTerritory(selectedElementId, territory)) deselectElement()
  }

  // Mirror state into the address bar. Each new element, view or territory is a step for
  // the Back button; switching tabs just updates the current step.
  const lastNavigationRef = useRef<string | null>(null)
  useEffect(() => {
    const navigation = JSON.stringify([selectedElementId, viewMode, jurisdictionFilter])
    const isNewStep = lastNavigationRef.current !== null && lastNavigationRef.current !== navigation
    lastNavigationRef.current = navigation

    const name = selectedElementId && govElements[selectedElementId]?.name
    const search = buildUrlSearch(
      { elementId: selectedElementId, view: viewMode, tab: detailTab, territory: jurisdictionFilter },
      window.location.search,
    )
    if (search !== window.location.search) {
      const url = window.location.pathname + search + window.location.hash
      if (isNewStep) window.history.pushState(null, '', url)
      else window.history.replaceState(null, '', url)
    }
    document.title = name ? `${name} · ${APP_TITLE}` : APP_TITLE
  }, [selectedElementId, viewMode, detailTab, jurisdictionFilter])

  // Back / Forward: restore whatever the address bar now says
  useEffect(() => {
    const handler = () => {
      const next = parseUrlState(window.location.search)
      setSelectedElementId(next.elementId)
      setPreviewedElementId(next.elementId)
      setElementPaneVisible(next.elementId !== null)
      if (!next.elementId) setSheetState('closed')
      setViewMode(next.view)
      setDetailTab(next.tab)
      setJurisdictionFilter(next.territory)
    }
    window.addEventListener('popstate', handler)
    return () => window.removeEventListener('popstate', handler)
  }, [])

  // "/" opens search (or returns to it) from anywhere except a text field
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
      if ((e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable]')) return
      e.preventDefault()
      setSearchOpen(true)
      setInfoOpen(false)
      setCategoriesOpen(false)
      document.querySelector<HTMLInputElement>('.search-input')?.select() // already open
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  const closeElementPane = useCallback(() => {
    setElementPaneVisible(false)
    if (isMobile) setSheetState('closed')
    // selectedElementId is kept — chart stays focused on last element
  }, [isMobile])

  // Sheet height helpers
  const getTranslateForState = (state: SheetState): number => {
    if (!sheetRef.current) return 0
    const vh = window.innerHeight
    if (state === 'closed') return vh
    if (state === 'partial') return vh * 0.55   // show 45vh
    return vh * 0.10                             // show 90vh
  }

  // Drag handlers (attached to handle only)
  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    if (!sheetRef.current) return
    isDragging.current = true
    dragStartY.current = e.clientY
    const currentTranslate = getTranslateForState(sheetState)
    dragStartTranslate.current = currentTranslate
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    // Disable transition during drag
    sheetRef.current.style.transition = 'none'
  }, [sheetState])

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (!isDragging.current || !sheetRef.current) return
    const delta = e.clientY - dragStartY.current
    const newTranslate = Math.max(0, dragStartTranslate.current + delta)
    sheetRef.current.style.transform = `translateY(${newTranslate}px)`
  }, [])

  const handlePointerUp = useCallback((e: React.PointerEvent) => {
    if (!isDragging.current || !sheetRef.current) return
    isDragging.current = false
    sheetRef.current.style.transition = ''
    sheetRef.current.style.transform = ''

    const delta = e.clientY - dragStartY.current
    if (delta > 80) {
      // Dragged down — close if partial, go partial if full
      if (sheetState === 'full') setSheetState('partial')
      else closeElementPane()
    } else if (delta < -60 && sheetState === 'partial') {
      // Dragged up from partial — go full
      setSheetState('full')
    }
    // else snap back to current state (CSS transition handles it)
  }, [sheetState, closeElementPane])

  return (
    <div className={`app${darkMode ? ' app-dark' : ''}`}>
      <header className="app-header">
        <div className="app-header-text">
          <h1>Machinery of Government</h1>
          <p>Explore the organisation and relationships of HM Government · by <a href="https://x.com/Hrushworth" target="_blank" rel="noopener noreferrer">@hrushworth</a></p>
        </div>
        <div className="header-buttons">
          <button
            className="header-button"
            onClick={() => { setInfoOpen(o => !o); setSearchOpen(false); setCategoriesOpen(false); if (isMobile) closeElementPane() }}
            aria-label="Toggle info panel"
            aria-pressed={infoOpen}
          >
            ? Help
          </button>
          <button
            className="header-button"
            onClick={() => { setCategoriesOpen(o => !o); setSearchOpen(false); setInfoOpen(false); if (isMobile) closeElementPane() }}
            aria-label="Toggle categories"
            aria-pressed={categoriesOpen}
          >
            🗂️ Categories
          </button>
          <button
            className="header-button"
            onClick={() => { setSearchOpen(o => !o); setInfoOpen(false); setCategoriesOpen(false); if (isMobile) closeElementPane() }}
            aria-label="Toggle search"
            aria-keyshortcuts="/"
            title="Search (press /)"
            aria-pressed={searchOpen}
          >
            🔍 Search
          </button>
        </div>
      </header>

      <div className="app-container">
        {/* Each side pane is followed (left panes) or preceded (right panes) by its resize
            handle, sharing the pane's flex order so the handle sits on the chart-facing edge */}
        {selectedCategory && (
          <>
            <aside className="details-panel category-pane" style={paneStyle('category')}>
              <CategoryInfo
                category={selectedCategory.category}
                subtype={selectedCategory.subtype}
                onClose={() => setSelectedCategory(null)}
                onSelectElement={(id) => selectElement(id, true)}
              />
            </aside>
            {paneResizer('category', 'right', 1, 'category pane')}
          </>
        )}

        {selectedTagId && (
          <>
            <aside className="details-panel category-pane" style={paneStyle('category')}>
              <TagInfo
                tagId={selectedTagId}
                onClose={() => setSelectedTagId(null)}
                onSelectElement={(id) => selectElement(id, true)}
              />
            </aside>
            {paneResizer('category', 'right', 1, 'tag pane')}
          </>
        )}


        {/* Desktop element pane — hidden on mobile (bottom sheet used instead) */}
        {!isMobile && selectedElementId && elementPaneVisible && (
          <>
            <aside className="details-panel element-pane" style={paneStyle('element')}>
              <ElementDetails
                elementId={selectedElementId}
                activeTab={detailTab}
                onTabChange={setDetailTab}
                onSelectElement={selectElement}
                onClose={closeElementPane}
                onOpenCategory={(category, subtype) => setSelectedCategory({ category, subtype })}
                onOpenTag={(tagId) => setSelectedTagId(tagId)}
              />
            </aside>
            {paneResizer('element', 'right', 2, 'details pane')}
          </>
        )}

        <div className="chart-container" style={{ position: 'relative' }}>
          {viewMode === 'focus' ? (
            <OrgChart
              onSelectElement={selectElement}
              selectedElementId={selectedElementId}
              previewedElementId={previewedElementId}
              darkMode={darkMode}
              isMobile={isMobile}
            />
          ) : viewMode === 'gravity' ? (
            <GravityView
              onSelectElement={selectElement}
              onDeselect={deselectElement}
              onReset={() => setJurisdictionFilter(null)}
              selectedElementId={selectedElementId}
              previewedElementId={previewedElementId}
              darkMode={darkMode}
              highlightIds={searchOpen ? searchHighlightIds : null}
              jurisdictionIds={jurisdictionHighlightIds}
              isMobile={isMobile}
            />
          ) : (
            <FullView
              onSelectElement={selectElement}
              onDeselect={deselectElement}
              onReset={() => setJurisdictionFilter(null)}
              selectedElementId={selectedElementId}
              previewedElementId={previewedElementId}
              darkMode={darkMode}
              highlightIds={searchOpen ? searchHighlightIds : null}
              jurisdictionIds={jurisdictionHighlightIds}
              isMobile={isMobile}
            />
          )}
          <div className="chart-overlay-buttons">
            <div className="view-switch" role="group" aria-label="Chart view">
              {VIEW_OPTIONS.map(({ mode, label, title }) => (
                <button
                  key={mode}
                  className={`chart-btn${viewMode === mode ? ' chart-btn-active' : ''}`}
                  onClick={() => setViewMode(mode)}
                  title={title}
                  aria-pressed={viewMode === mode}
                >
                  {label}
                </button>
              ))}
            </div>
            {!isMobile && (
              <button
                className={`chart-btn${legendVisible ? ' chart-btn-active' : ''}`}
                onClick={() => setLegendVisible(v => !v)}
                title={legendVisible ? 'Hide legend' : 'Show legend'}
                aria-label={legendVisible ? 'Hide legend' : 'Show legend'}
              >
                ☰ Legend
              </button>
            )}
            <div style={{ position: 'relative' }}>
              <button
                className={`chart-btn${jurisdictionFilter ? ' chart-btn-active' : ''}`}
                onClick={() => setJurisdictionPanelOpen(o => !o)}
                title={jurisdictionFilter ? `Jurisdiction: ${jurisdictionInfo[jurisdictionFilter].label}` : 'Filter by jurisdiction'}
                aria-label="Filter by jurisdiction"
              >
                🌍{jurisdictionFilter ? ` ${jurisdictionInfo[jurisdictionFilter].shortLabel}` : ' Territory'}
              </button>
              {jurisdictionPanelOpen && (
                <JurisdictionFilter
                  active={jurisdictionFilter}
                  onChange={changeTerritory}
                  onClose={() => setJurisdictionPanelOpen(false)}
                />
              )}
            </div>
            <button
              className="chart-btn"
              onClick={() => setDarkOverride(!darkMode)}
              title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label={darkMode ? 'Light mode' : 'Dark mode'}
            >
              {darkMode ? '☀' : '☾'}
            </button>
          </div>
          {!isMobile && legendVisible && (
            <Legend
              showGroups={viewMode === 'focus'}
              onOpenCategory={(category, subtype) => setSelectedCategory({ category, subtype })}
            />
          )}
        </div>

        {searchOpen && (
          <>
            {paneResizer('search', 'left', 4, 'search pane')}
            <aside className="details-panel search-panel" style={paneStyle('search')}>
              <SearchPane
                onSelectElement={(id) => selectElement(id, true)}
                onClose={() => { setSearchOpen(false); setSearchHighlightIds(null) }}
                onResultsChange={setSearchHighlightIds}
              />
            </aside>
          </>
        )}

        {infoOpen && (
          <>
            {paneResizer('info', 'left', 5, 'help pane')}
            <aside className="details-panel info-panel" style={paneStyle('info')}>
              <InfoPane onClose={() => setInfoOpen(false)} />
            </aside>
          </>
        )}

        {categoriesOpen && (
          <>
            {paneResizer('categories', 'left', 4, 'categories pane')}
            <aside className="details-panel search-panel" style={paneStyle('categories')}>
              <CategoriesPane
                onOpenCategory={(category, subtype) => {
                  setSelectedCategory({ category, subtype })
                  setCategoriesOpen(false)
                }}
                onOpenTag={(tagId) => {
                  setSelectedTagId(tagId)
                  setCategoriesOpen(false)
                }}
                onClose={() => setCategoriesOpen(false)}
                isMobile={isMobile}
              />
            </aside>
          </>
        )}
      </div>

      {/* Mobile bottom sheet — rendered outside app-container to avoid overflow:hidden clipping */}
      {isMobile && selectedElementId && (
        <>
          {sheetState !== 'closed' && (
            <div
              className="bottom-sheet-backdrop"
              onClick={closeElementPane}
              aria-hidden="true"
            />
          )}
          <div
            className="bottom-sheet"
            data-state={sheetState}
            ref={sheetRef}
            role="dialog"
            aria-modal="true"
            aria-label="Element details"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
          >
            <div
              className="bottom-sheet-handle"
              onClick={() => {
                if (sheetState === 'closed') setSheetState('partial')
                else if (sheetState === 'partial') setSheetState('full')
              }}
              aria-label={sheetState === 'partial' ? 'Expand panel' : 'Collapse panel'}
              role="button"
              tabIndex={0}
            />
            <div className="bottom-sheet-content">
              <ElementDetails
                elementId={selectedElementId}
                activeTab={detailTab}
                onTabChange={setDetailTab}
                onSelectElement={(id) => selectElement(id, true)}
                onClose={closeElementPane}
                onOpenCategory={(category, subtype) => setSelectedCategory({ category, subtype })}
                onOpenTag={(tagId) => setSelectedTagId(tagId)}
                isMobile={isMobile}
              />
            </div>
          </div>
        </>
      )}

      {/* Mobile selection chip — shown when an element is previewed/selected and sheet is closed */}
      {isMobile && previewedElementId && sheetState === 'closed' && govElements[previewedElementId] && (() => {
        const el = govElements[previewedElementId]
        const subtitle = el.role ?? el.subtype.split('-').map((w: string) => w.toUpperCase() === 'NDPB' ? 'NDPB' : w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
        const isSelected = previewedElementId === selectedElementId
        return (
          <div className="mobile-selection-chip">
            <div className="mobile-selection-chip-text">
              <span className="mobile-selection-chip-name">{el.name}</span>
              <span className="mobile-selection-chip-sub">
                <ElementShape category={el.category} subtype={el.subtype} />
                {subtitle}
              </span>
            </div>
            {isSelected ? (
              <button
                className="mobile-selection-chip-btn"
                onClick={() => { closeOtherMobilePanes(); setElementPaneVisible(true); setSheetState('full') }}
                aria-label="View details"
              >
                Details →
              </button>
            ) : (
              <button
                className="mobile-selection-chip-btn"
                onClick={() => { closeOtherMobilePanes(); setSelectedElementId(previewedElementId); setElementPaneVisible(true); setSheetState('full') }}
                aria-label="Select element"
              >
                Select
              </button>
            )}
          </div>
        )
      })()}

      {/* Mobile bottom nav bar */}
      {isMobile && (
        <nav className="mobile-bottom-nav" aria-label="Main navigation">
          {selectedElementId && (
            <button
              className={`mobile-nav-tab${elementPaneVisible && sheetState !== 'closed' ? ' mobile-nav-tab-active' : ''}`}
              onClick={() => {
                if (sheetState === 'closed') {
                  closeOtherMobilePanes()
                  setElementPaneVisible(true)
                  setSheetState('partial')
                } else {
                  closeElementPane()
                }
              }}
              aria-label="Selected element"
            >
              <span className="mobile-nav-icon">📋</span>
              <span className="mobile-nav-label">Details</span>
            </button>
          )}
          <button
            className={`mobile-nav-tab${searchOpen ? ' mobile-nav-tab-active' : ''}`}
            onClick={() => { setSearchOpen(o => !o); setInfoOpen(false); setCategoriesOpen(false); closeElementPane() }}
            aria-label="Search"
          >
            <span className="mobile-nav-icon">🔍</span>
            <span className="mobile-nav-label">Search</span>
          </button>
          <button
            className={`mobile-nav-tab${categoriesOpen ? ' mobile-nav-tab-active' : ''}`}
            onClick={() => { setCategoriesOpen(o => !o); setSearchOpen(false); setInfoOpen(false); closeElementPane() }}
            aria-label="Categories"
          >
            <span className="mobile-nav-icon">🗂️</span>
            <span className="mobile-nav-label">Categories</span>
          </button>
          <button
            className={`mobile-nav-tab${infoOpen ? ' mobile-nav-tab-active' : ''}`}
            onClick={() => { setInfoOpen(o => !o); setSearchOpen(false); setCategoriesOpen(false); closeElementPane() }}
            aria-label="Help"
          >
            <span className="mobile-nav-icon">❓</span>
            <span className="mobile-nav-label">Help</span>
          </button>
        </nav>
      )}
    </div>
  )
}

export default App
