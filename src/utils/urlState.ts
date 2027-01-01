import { govElements } from '../data/elements'
import { elementMatchesJurisdiction, jurisdictionInfo, type Jurisdiction } from '../data/jurisdictions'

// The parts of the app's state that live in the address bar, so a view can be shared,
// bookmarked, refreshed and navigated with Back / Forward. Defaults are left out of the URL.

const VIEW_MODES = ['radial', 'gravity', 'focus'] as const
export type ViewMode = typeof VIEW_MODES[number]

const DETAIL_TABS = ['info', 'powers', 'budget', 'staff', 'org'] as const
export type DetailTab = typeof DETAIL_TABS[number]

export interface UrlState {
  elementId: string | null
  view: ViewMode
  tab: DetailTab
  territory: Jurisdiction | null
}

export const matchesTerritory = (elementId: string, territory: Jurisdiction) =>
  elementMatchesJurisdiction(govElements[elementId]?.jurisdictions, territory)

/** Read state from a query string. Unknown values fall back to the defaults. */
export function parseUrlState(search: string): UrlState {
  const params = new URLSearchParams(search)
  const oneOf = <T extends string>(options: readonly T[], value: string | null, fallback: T) =>
    options.find(o => o === value) ?? fallback

  const el = params.get('el')
  const elementId = el && Object.keys(govElements).includes(el) ? el : null
  const t = params.get('territory')
  let territory = t && Object.keys(jurisdictionInfo).includes(t) ? t as Jurisdiction : null
  // An element hidden by the filter couldn't be shown, so the element takes priority
  if (elementId && territory && !matchesTerritory(elementId, territory)) territory = null

  return {
    elementId,
    view: oneOf(VIEW_MODES, params.get('view'), 'radial'),
    tab: elementId ? oneOf(DETAIL_TABS, params.get('tab'), 'info') : 'info',
    territory,
  }
}

/** Write state into a query string, keeping any unrelated parameters already there. */
export function buildUrlSearch(state: UrlState, currentSearch: string): string {
  const params = new URLSearchParams(currentSearch)
  const set = (key: string, value: string | null) => value ? params.set(key, value) : params.delete(key)
  set('el', state.elementId)
  set('view', state.view === 'radial' ? null : state.view)
  set('tab', state.elementId && state.tab !== 'info' ? state.tab : null)
  set('territory', state.territory)
  const query = params.toString()
  return query ? `?${query}` : ''
}
