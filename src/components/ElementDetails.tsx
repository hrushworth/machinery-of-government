import { Fragment, useState, useRef, useCallback, useEffect } from 'react'
import { getElement, getConnectedElements, tagDefinitions, type GovElement } from '../data/elements'
import { jurisdictionInfo } from '../data/jurisdictions'
import { getElementColor } from '../utils/colors'
import { getBreadcrumb } from '../utils/breadcrumb'
import type { DetailTab as Tab } from '../utils/urlState'
import { powerProfiles } from '../data/powers'
import { budgetProfiles } from '../data/budgets'
import { getStaffProfileSeries } from '../data/staffing'
import { professionProfiles } from '../data/professions'
import { organogramProfiles } from '../data/organograms'
import BudgetTab from './BudgetTab'
import StaffTab from './StaffTab'
import OrgTab from './OrgTab'
import './ElementDetails.css'

interface ElementDetailsProps {
  elementId: string
  activeTab: Tab
  onTabChange: (tab: Tab) => void
  onSelectElement: (id: string) => void
  onClose: () => void
  onOpenCategory: (category: string, subtype: string) => void
  onOpenTag: (tagId: string) => void
  isMobile?: boolean
}

const getCategoryLabel = (category: string, subtype: string): string => {
  const labels: Record<string, Record<string, string>> = {
    official: {
      'prime-minister': '👑 Prime Minister',
      'cabinet-minister': '🌟 Cabinet Minister',
      'junior-minister': '👤 Junior Minister',
      'civil-servant': '👤 Civil Servant',
      independent: '👤 Independent Official',
    },
    department: {
      ministerial: '🏛️ Ministerial Department',
      'non-ministerial': '🏛️ Non-Ministerial Department',
      agency: '⚙️ Executive Agency',
      'division-directorate': '⚙️ Division / Directorate',
    },
    body: {
      'executive-ndpb': '📋 Executive NDPB',
      'advisory-ndpb': '💡 Advisory NDPB',
      'tribunal': '⚖️ Tribunal',
      'public-corporation': '🏢 Public Corporation',
      'royal-charter-body': '📜 Royal Charter Body',
      other: '🔗 Other Body',
    },
    group: {
      cabinet: '⭐ Cabinet',
      'other-group': '⭐ Group',
    },
  }
  return labels[category]?.[subtype] || 'Unknown'
}

const getBodyEmoji = (subtype: string) =>
  subtype === 'executive-ndpb' ? '📋' :
  subtype === 'advisory-ndpb' ? '💡' :
  subtype === 'tribunal' ? '⚖️' :
  subtype === 'public-corporation' ? '🏢' :
  subtype === 'royal-charter-body' ? '📜' : '🔗'

// A related element in the Info tab: a real button, so it can be reached and opened by keyboard
function RelatedItem({ element, secondary, onSelect }: { element: GovElement; secondary?: boolean; onSelect: (id: string) => void }) {
  const color = getElementColor(element.category, element.subtype)
  return (
    <li>
      <button
        type="button"
        className={`list-card${secondary ? ' relationship-item-secondary' : ''}`}
        onClick={() => onSelect(element.id)}
        style={{ borderLeftColor: color, '--item-colour': color } as React.CSSProperties}
      >
        <span className="item-type" aria-hidden="true">
          {element.category === 'official' ? '👤' : element.category === 'department' ? '🏛️' : element.category === 'group' ? '⭐' : getBodyEmoji(element.subtype)}
        </span>
        <span className="item-content">
          <span className="list-card-name">{element.name}</span>
          {element.currentHolder && (
            <span className="list-card-note">{element.currentHolder}</span>
          )}
          <span className="list-card-note item-category">
            {getCategoryLabel(element.category, element.subtype).replace(/^[^\s]*\s/, '')}
          </span>
        </span>
      </button>
    </li>
  )
}

export default function ElementDetails({ elementId, activeTab, onTabChange, onSelectElement, onClose, onOpenCategory, onOpenTag, isMobile }: ElementDetailsProps) {
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set())
  const [activePowerTypes, setActivePowerTypes] = useState<Set<string>>(new Set(['power', 'duty', 'function', 'responsibility']))
  const tabBarWrapperRef = useRef<HTMLDivElement>(null)
  const tabContentRef = useRef<HTMLDivElement>(null)

  const selectTab = useCallback((tab: Tab) => {
    onTabChange(tab)
    // If the pane is scrolled so the sticky tab bar is pinned over earlier content,
    // jump back so the newly selected tab starts at its top rather than mid-way down
    const wrapper = tabBarWrapperRef.current
    const content = tabContentRef.current
    const scroller = wrapper?.closest('.details-panel, .bottom-sheet-content')
    if (!wrapper || !content || !scroller) return
    const gap = parseFloat(getComputedStyle(wrapper).marginBottom) || 0
    const overlap = content.getBoundingClientRect().top - (wrapper.getBoundingClientRect().bottom + gap)
    if (overlap < 0) scroller.scrollTop += overlap
  }, [onTabChange])

  // Opening a related element replaces the button that was pressed, which would drop keyboard
  // focus back to the top of the page. Move it to the new element's heading instead.
  const headingRef = useRef<HTMLHeadingElement>(null)
  const focusHeadingRef = useRef(false)
  const openRelated = useCallback((id: string) => {
    focusHeadingRef.current = id !== elementId // some staff rows link to the element already open
    onSelectElement(id)
  }, [elementId, onSelectElement])
  useEffect(() => {
    if (focusHeadingRef.current) headingRef.current?.focus()
    focusHeadingRef.current = false
  }, [elementId])

  const element = getElement(elementId)
  const connected = getConnectedElements(elementId)
  const powerProfile = powerProfiles[elementId]
  const budgetProfile = budgetProfiles[elementId]
  const staffHistory = getStaffProfileSeries(elementId)
  const staffProfile = staffHistory[staffHistory.length - 1]
  const professionProfile = professionProfiles[elementId]
  const orgProfile = organogramProfiles[elementId]

  if (!element) {
    return <div className="element-details">Element not found</div>
  }

  const formatSinceDate = (isoDate: string): string => {
    const [year, month, day] = isoDate.split('-').map(Number)
    const date = new Date(year, month - 1, day)
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    return `Since ${String(date.getDate()).padStart(2, '0')} ${months[date.getMonth()]} ${date.getFullYear()}`
  }

  // Helper function to determine relationship descriptions
  const getRelationshipLabel = (parent: any, child: any): { parentLabel: string; childLabel: string } => {
    if (parent.category === 'official' && parent.subtype === 'cabinet-minister' &&
        child.category === 'official' && child.subtype === 'junior-minister') {
      return { parentLabel: 'oversees', childLabel: 'overseen by' }
    }
    if (parent.category === 'official' && child.category === 'official') {
      return { parentLabel: 'appoints', childLabel: 'appointed by' }
    }
    if (parent.category === 'official' && child.category === 'department' && child.subtype === 'ministerial') {
      return { parentLabel: 'leads', childLabel: 'led by' }
    }
    if (parent.category === 'official' && parent.subtype === 'civil-servant' &&
        child.category === 'department' && child.subtype === 'non-ministerial') {
      return { parentLabel: 'leads', childLabel: 'led by' }
    }
    if (parent.category === 'official' && parent.subtype === 'independent' &&
        child.category === 'department' && child.subtype === 'non-ministerial') {
      return { parentLabel: 'leads', childLabel: 'led by' }
    }
    if (parent.category === 'official' && child.category === 'department' && child.subtype === 'non-ministerial') {
      return { parentLabel: 'sponsors', childLabel: 'sponsored by' }
    }
    if (parent.category === 'department' && child.category === 'department' &&
        (child.subtype === 'agency' || child.subtype === 'division-directorate')) {
      return { parentLabel: 'is parent of', childLabel: 'is child of' }
    }
    if (parent.category === 'department' && parent.subtype === 'ministerial' &&
        child.category === 'department' && child.subtype === 'non-ministerial') {
      return { parentLabel: 'supports', childLabel: 'supported by' }
    }
    if (parent.category === 'department' && child.category === 'body' &&
        (child.subtype === 'executive-ndpb' || child.subtype === 'advisory-ndpb' || child.subtype === 'tribunal')) {
      return { parentLabel: 'sponsors', childLabel: 'sponsored by' }
    }
    if (parent.category === 'group') {
      return { parentLabel: 'includes', childLabel: 'member of' }
    }
    return { parentLabel: 'works with', childLabel: 'works with' }
  }

  // ── Tab: Info ──────────────────────────────────────────────────────────────
  const renderInfo = () => (
    <>
      <p className="element-description">{element.description}</p>

      {professionProfile && professionProfile.professions.length > 0 && (() => {
        const sectionKey = 'regulated-professions'
        const isCollapsed = collapsedSections.has(sectionKey)
        return (
          <div className={`detail-section professions-section${isMobile ? ' detail-section-collapsible' : ''}${isCollapsed ? ' collapsed' : ''}`}>
            <h3 className="section-label" onClick={() => isMobile && setCollapsedSections(prev => {
              const next = new Set(prev)
              next.has(sectionKey) ? next.delete(sectionKey) : next.add(sectionKey)
              return next
            })}>Regulated professions</h3>
            <p className="professions-intro">
              {element.name} regulates the following profession{professionProfile.professions.length !== 1 ? 's' : ''}
              {professionProfile.onBehalfOf ? ` on behalf of ${professionProfile.onBehalfOf}` : ''}:
            </p>
            <ul className="professions-list">
              {professionProfile.professions.map((prof, i) => (
                <li key={i} className="profession-item">
                  <span className="profession-name">{prof.name}</span>
                  {prof.jurisdictionNote && (
                    <span className="profession-jurisdiction">{prof.jurisdictionNote}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )
      })()}

      {element.tags && element.tags.length > 0 && (() => {
        const typeTags = element.tags!.filter(t => tagDefinitions[t]?.tagCategory === 'type').map(t => tagDefinitions[t])
        const sectorTags = element.tags!.filter(t => tagDefinitions[t]?.tagCategory === 'sector').map(t => tagDefinitions[t])
        return (
          <div className="element-tags">
            {typeTags.length > 0 && (
              <div className="element-tag-row">
                {typeTags.map(tag => (
                  <span key={tag.id} className="pill pill-filled" style={{ '--pill-colour': tag.colour } as React.CSSProperties}
                    onClick={() => onOpenTag(tag.id)} role="button" tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && onOpenTag(tag.id)}>
                    {tag.label}
                  </span>
                ))}
              </div>
            )}
            {sectorTags.length > 0 && (
              <div className="element-tag-row">
                {sectorTags.map(tag => (
                  <span key={tag.id} className="pill" style={{ '--pill-colour': tag.colour } as React.CSSProperties}
                    onClick={() => onOpenTag(tag.id)} role="button" tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && onOpenTag(tag.id)}>
                    {tag.label}
                  </span>
                ))}
              </div>
            )}
          </div>
        )
      })()}

      {element.role && (
        <div className="detail-section">
          <h3 className="section-label">Role</h3>
          <p className="role-text">{element.role}</p>
        </div>
      )}

      {element.currentHolder && (
        <div className="detail-section">
          <h3 className="section-label">Current Holder</h3>
          <p className="role-text">
            {element.currentHolder}
            {element.currentHolderSince && (
              <span className="role-text-since">{formatSinceDate(element.currentHolderSince)}</span>
            )}
          </p>
        </div>
      )}

      {element.jurisdictions && element.jurisdictions.length > 0 && (
        <div className="detail-section">
          <h3 className="section-label">Jurisdiction</h3>
          <p className="role-text">
            {element.jurisdictions.map(j => jurisdictionInfo[j]?.label ?? j).join(', ')}
          </p>
        </div>
      )}

      {element.infoUrl && (
        <div className="detail-section">
          <h3 className="section-label">Further Information</h3>
          <a href={element.infoUrl} target="_blank" rel="noopener noreferrer" className="external-link">
            View more details ↗
          </a>
        </div>
      )}

      {(connected.parents.length > 0 || connected.secondaryParents.length > 0) && (
        <>
          {Array.from(new Set(
            connected.parents.map(parent => getRelationshipLabel(parent, element).childLabel)
          )).map((relationshipType) => {
            const sectionKey = `parent-${relationshipType}`
            const isCollapsed = collapsedSections.has(sectionKey)
            return (
            <div key={relationshipType} className={`detail-section${isMobile ? ' detail-section-collapsible' : ''}${isCollapsed ? ' collapsed' : ''}`}>
              <h3 className="section-label" onClick={() => isMobile && setCollapsedSections(prev => {
                const next = new Set(prev)
                next.has(sectionKey) ? next.delete(sectionKey) : next.add(sectionKey)
                return next
              })}>{relationshipType.charAt(0).toUpperCase() + relationshipType.slice(1)}</h3>
              <ul className="element-list">
                {connected.parents.filter(parent => {
                  const { childLabel } = getRelationshipLabel(parent, element)
                  return childLabel === relationshipType
                }).map(parent => (
                  <RelatedItem key={parent.id} element={parent} onSelect={openRelated} />
                ))}
              </ul>
            </div>
          )})}
          {connected.secondaryParents.length > 0 && (() => {
            const sectionKey = 'secondary-parent'
            const isCollapsed = collapsedSections.has(sectionKey)
            return (
              <div className={`detail-section${isMobile ? ' detail-section-collapsible' : ''}${isCollapsed ? ' collapsed' : ''}`}>
                <h3 className="section-label" onClick={() => isMobile && setCollapsedSections(prev => {
                  const next = new Set(prev)
                  next.has(sectionKey) ? next.delete(sectionKey) : next.add(sectionKey)
                  return next
                })}>{element.category === 'department' ? 'Also led by' : 'Also sponsored by'}</h3>
                <ul className="element-list">
                  {connected.secondaryParents.map(parent => (
                    <RelatedItem key={parent.id} element={parent} secondary onSelect={openRelated} />
                  ))}
                </ul>
              </div>
            )
          })()}
        </>
      )}

      {(connected.children.length > 0 || connected.secondaryChildren.length > 0) && (
        <>
          {Array.from(new Set([
            ...connected.children.map(child => getRelationshipLabel(element, child).parentLabel),
            ...connected.secondaryChildren.map(child => getRelationshipLabel(element, child).parentLabel),
          ])).sort((a, b) => {
            const order = ['leads', 'is parent of', 'supports', 'oversees', 'appoints', 'includes', 'sponsors', 'works with']
            return (order.indexOf(a) ?? 99) - (order.indexOf(b) ?? 99)
          }).map((relationshipType) => {
            const sectionKey = `child-${relationshipType}`
            const isCollapsed = collapsedSections.has(sectionKey)
            const primaryItems = connected.children.filter(child => getRelationshipLabel(element, child).parentLabel === relationshipType)
            const secondaryItems = connected.secondaryChildren.filter(child => getRelationshipLabel(element, child).parentLabel === relationshipType)
            return (
            <div key={relationshipType} className={`detail-section${isMobile ? ' detail-section-collapsible' : ''}${isCollapsed ? ' collapsed' : ''}`}>
              <h3 className="section-label" onClick={() => isMobile && setCollapsedSections(prev => {
                const next = new Set(prev)
                next.has(sectionKey) ? next.delete(sectionKey) : next.add(sectionKey)
                return next
              })}>{relationshipType.charAt(0).toUpperCase() + relationshipType.slice(1)}</h3>
              <ul className="element-list">
                {[...primaryItems.map(c => ({ child: c, secondary: false })), ...secondaryItems.map(c => ({ child: c, secondary: true }))].map(({ child, secondary }) => (
                  <RelatedItem key={child.id} element={child} secondary={secondary} onSelect={openRelated} />
                ))}
              </ul>
            </div>
          )})}
        </>
      )}
    </>
  )

  // ── Tab: Powers ────────────────────────────────────────────────────────────
  const renderPowers = () => {
    if (!powerProfile) return null

    const typeOrder: Record<string, number> = { power: 0, duty: 1, function: 2, responsibility: 3 }
    const sorted = [...powerProfile.powers].sort((a, b) => (typeOrder[a.powerType] ?? 4) - (typeOrder[b.powerType] ?? 4))
    const presentTypes = Array.from(new Set(powerProfile.powers.map(p => p.powerType)))
      .sort((a, b) => (typeOrder[a] ?? 4) - (typeOrder[b] ?? 4))
    const filtered = sorted.filter(p => activePowerTypes.has(p.powerType))

    const toggleType = (type: string) => {
      setActivePowerTypes(prev => {
        const next = new Set(prev)
        if (next.has(type)) {
          if (next.size > 1) next.delete(type)
        } else {
          next.add(type)
        }
        return next
      })
    }

    const typeLabels: Record<string, string> = { power: 'Power', duty: 'Duty', function: 'Function', responsibility: 'Responsibility' }
    const typeHues: Record<string, string> = { power: 'purple', duty: 'blue', function: 'green', responsibility: 'amber' }
    const sourceBadges: Record<string, { label: string; hue: string }> = {
      act: { label: 'Act', hue: 'green' },
      'statutory-instrument': { label: 'SI', hue: 'blue' },
      prerogative: { label: 'Prerogative', hue: 'amber' },
      'case-law': { label: 'Case law', hue: 'red' },
      convention: { label: 'Convention', hue: 'purple' },
    }

    return (
      <>
        {presentTypes.length > 1 && (
          <div className="power-filters">
            {presentTypes.map(type => (
              <button
                key={type}
                className={`pill${activePowerTypes.has(type) ? ' pill-filled' : ''}`}
                style={{ '--pill-colour': `var(--badge-${typeHues[type]})` } as React.CSSProperties}
                onClick={() => toggleType(type)}
                aria-pressed={activePowerTypes.has(type)}
              >
                {typeLabels[type]}
              </button>
            ))}
          </div>
        )}
        {filtered.map(power => (
          <div key={power.id} className="power-card" style={{ borderLeftColor: `var(--badge-${typeHues[power.powerType]})` }}>
            <div className="power-card-header">
              <span className={`badge badge-${typeHues[power.powerType]}`}>
                {typeLabels[power.powerType]}
              </span>
              {power.inForceFrom && (
                <span className="power-since">Since {power.inForceFrom}</span>
              )}
            </div>
            <div className="power-title">{power.title}</div>
            <p className="power-description">{power.description}</p>

            {power.sources.length > 0 && (
              <div className="power-sources">
                <div className="section-label">Source{power.sources.length > 1 ? 's' : ''}</div>
                <ul className="power-sources-list">
                  {power.sources.map((src, i) => (
                    <li key={i} className="power-source-item">
                      <span className={`badge badge-${sourceBadges[src.type].hue}`}>{sourceBadges[src.type].label}</span>
                      {src.legislationUrl ? (
                        <a href={src.legislationUrl} target="_blank" rel="noopener noreferrer" className="source-link">
                          {src.title}{src.section ? `, ${src.section}` : ''}
                        </a>
                      ) : (
                        <span className="source-text">
                          {src.title}{src.section ? `, ${src.section}` : ''}
                          {src.caseRef ? ` — ${src.caseRef}` : ''}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {power.notes && (
              <p className="power-notes">{power.notes}</p>
            )}
          </div>
        ))}
        {powerProfile.lastReviewed && (
          <p className="tab-reviewed">Data last reviewed: {powerProfile.lastReviewed}</p>
        )}
      </>
    )
  }

  // ── Tab bar ────────────────────────────────────────────────────────────────
  // Only tabs with something in them are offered
  const tabs: { id: Tab; label: string; count?: string }[] = [{ id: 'info', label: 'Info' }]
  if (powerProfile?.powers.length) tabs.push({ id: 'powers', label: 'Powers', count: String(powerProfile.powers.length) })
  if (element.category !== 'official') {
    if (budgetProfile?.budgets.length) tabs.push({ id: 'budget', label: 'Budget', count: budgetProfile.budgets[0].financialYear })
    if (staffProfile) tabs.push({ id: 'staff', label: 'Staff', count: staffProfile.grades.total.toLocaleString() })
    if (orgProfile) tabs.push({ id: 'org', label: 'Org', count: String(orgProfile.posts.length) })
  }
  const hasTabs = tabs.length > 1
  // The open tab may not exist for this element (e.g. after moving to a related one) — show Info
  const currentTab: Tab = tabs.some(t => t.id === activeTab) ? activeTab : 'info'

  // WAI-ARIA tabs pattern: arrow keys / Home / End move between tabs
  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const i = tabs.findIndex(t => t.id === currentTab)
    const next =
      e.key === 'ArrowRight' ? (i + 1) % tabs.length :
      e.key === 'ArrowLeft' ? (i - 1 + tabs.length) % tabs.length :
      e.key === 'Home' ? 0 :
      e.key === 'End' ? tabs.length - 1 : null
    if (next === null) return
    e.preventDefault()
    selectTab(tabs[next].id)
    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
  }

  const breadcrumb = getBreadcrumb(elementId)

  return (
    <div className="element-details">
      {breadcrumb.length > 0 && (
        <nav className="element-breadcrumb" aria-label="Where this sits in government">
          {breadcrumb.map((ancestor, i) => (
            <Fragment key={ancestor.id}>
              {i > 0 && <span className="element-breadcrumb-separator" aria-hidden="true">›</span>}
              <button onClick={() => openRelated(ancestor.id)} title={ancestor.name}>
                {ancestor.shortName ?? ancestor.name}
              </button>
            </Fragment>
          ))}
        </nav>
      )}
      <div className="element-header">
        <div className="header-content">
          <h2 ref={headingRef} tabIndex={-1}>{element.name}</h2>
          <span
            className="element-type category-button"
            onClick={() => onOpenCategory(element.category, element.subtype === 'independent' ? 'other' : element.subtype)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === 'Enter' && onOpenCategory(element.category, element.subtype === 'independent' ? 'other' : element.subtype)}
          >
            {getCategoryLabel(element.category, element.subtype)}
          </span>
        </div>
        <button
          className="close-button-header"
          onClick={onClose}
          aria-label="Close details panel"
        >
          ✕
        </button>
      </div>

      {/* With only Info to show there is nothing to switch between, so no tab bar */}
      {hasTabs && <div className="tab-bar-wrapper" ref={tabBarWrapperRef}>
      <div className="tab-bar" role="tablist" aria-label="Element details" onKeyDown={handleTabKeyDown}>
        {tabs.map(tab => (
          <button
            key={tab.id}
            id={`element-tab-${tab.id}`}
            className={`tab-button${currentTab === tab.id ? ' tab-button-active' : ''}`}
            role="tab"
            aria-selected={currentTab === tab.id}
            aria-controls="element-tabpanel"
            tabIndex={currentTab === tab.id ? 0 : -1}
            onClick={() => selectTab(tab.id)}
          >
            {tab.label}
            {tab.count && <span className="count-badge">{tab.count}</span>}
          </button>
        ))}
      </div>
      </div>}

      <div
        className="tab-content"
        ref={tabContentRef}
        id="element-tabpanel"
        {...(hasTabs && { role: 'tabpanel', 'aria-labelledby': `element-tab-${currentTab}` })}
      >
        {currentTab === 'info' && renderInfo()}
        {currentTab === 'powers' && renderPowers()}
        {currentTab === 'budget' && <BudgetTab budgetProfile={budgetProfile} onSelectElement={openRelated} />}
        {/* key resets the tab's year / scope / chart state when the selected
            element changes, so a new organisation always opens on its latest year */}
        {currentTab === 'staff' && <StaffTab key={elementId} staffHistory={staffHistory} onSelectElement={openRelated} />}
        {currentTab === 'org' && orgProfile && <OrgTab key={elementId} orgProfile={orgProfile} />}
      </div>
    </div>
  )
}
