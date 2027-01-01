# CLAUDE.md — Developer Reference

This file is for Claude Code. It captures project conventions, architecture, and recurring patterns to avoid re-deriving them each session.

---

## Project overview

A React + TypeScript + Vite single-page app for exploring the structure of UK central government. Deployed via Cloudflare Pages. Data is static — no backend.

---

## Tech stack

- **React 19** with functional components and hooks only
- **TypeScript** (strict mode)
- **Vite 8** for build (`npm run build`, `npm run dev`); needs Node 22.12+, `.nvmrc` pins 26
- **xlsx** (OSCAR import script only) installs from cdn.sheetjs.com, not npm: the npm copy is abandoned with known vulnerabilities, so `npm outdated` will not report new versions
- **Cytoscape.js** for graph visualisations (`src/components/FullView.tsx`, `src/components/GravityView.tsx`)
- **cytoscape-cola** for force-directed layout (GravityView) — types declared in `src/cytoscape-cola.d.ts`
- **Recharts** for budget/staffing charts

---

## Reading large files

- Never read `src/App.tsx` whole. Search it, or read only the lines you need.

---

## Key data files (`src/data/`)

| File | Purpose |
|------|---------|
| `elements.ts` | All ~500+ gov elements (departments, bodies, officials). Central source of truth. |
| `jurisdictions.ts` | `Jurisdiction` type, `jurisdictionInfo`, `JURISDICTION_COVERS`, `elementMatchesJurisdiction()` |
| `professions.ts` | `professionProfiles` — regulated professions per element (for professional regulators) |
| `powers.ts` | Powers/functions per element |
| `budgets.ts` + `budgets-oscar.json` | Budget data |
| `staffing.ts` | Headcount data |
| `organograms.ts` | Senior organogram (SCS post hierarchy) data — point-in-time snapshots, not time-series |

### `elements.ts` structure

Each element has:
```ts
{
  id: string
  name: string
  shortName?: string       // chart label, also searchable
  aliases?: string[]       // "Also known as …"
  formerNames?: string[]   // "Successor to …"
  topics?: string[]        // "Related to: …"
  category: 'official' | 'department' | 'body' | 'group'
  subtype: string          // e.g. 'ministerial', 'executive-ndpb', 'cabinet-minister'
  parentIds: string[]
  secondaryParentIds?: string[]
  jurisdictions?: Jurisdiction[]   // defaults to ['uk'] if absent
  tags?: string[]          // e.g. 'professional-regulator', 'statutory-regulator'
  role?: string            // human-readable role title
  description?: string
}
```

Categories and their Cytoscape shapes:
- `official` → ellipse (pm=heptagon, cabinet-minister=octagon)
- `department` → rectangle (agency/division-directorate=roundrectangle)
- `body` → diamond (public-corporation/royal-charter-body/other=rhomboid, i.e. a parallelogram, in every view, legend and icon)
- `group` → not rendered in FullView/GravityView (skipped with `el.category === 'group'`)

---

## Views (`src/App.tsx` → `viewMode`)

Three views, chosen with the Radial / Gravity / Focus switch (`VIEW_OPTIONS`, `.view-switch`):

| viewMode | Component | Description |
|----------|-----------|-------------|
| `'radial'` | `FullView` | Concentric rings, preset layout, ring rotation on selection |
| `'gravity'` | `GravityView` | cytoscape-cola force layout, hierarchical flow (y-axis) |
| `'focus'` | `OrgChart` | Traditional org chart (hierarchical tree) |

Gravity is experimental and deliberately left out of Help.

---

## Jurisdiction system

- `jurisdictions?: Jurisdiction[]` on each element (default = `['uk']` if absent)
- Filter stored in `App.tsx` as `jurisdictionFilter: Jurisdiction | null`
- `jurisdictionHighlightIds` is a **memoised** array of matching element IDs (important — must stay stable reference)
- When filter is active in FullView/GravityView: non-matching nodes are **physically removed** from the Cytoscape graph (not just faded), layout is recomputed
- `JURISDICTION_COVERS` encodes hierarchy: filtering for `england` also shows `uk`, `gb`, `england-wales` elements
- Filter menu: "Any / All UK" = null (default); indented by `(JURISDICTION_COVERS[j].length - 1) * 12` px

---

## FullView architecture (`src/components/FullView.tsx`)

- Nodes placed on concentric rings; ring assignment via `computeTiers(includedIds?)` + `buildPositions(tiers)`
- Module-level `tierMap`, `nodePositions`, `baseNodeAngles`, `ringData` for the full (unfiltered) graph
- When jurisdiction filter active: recomputes filtered versions, stores in `currentTierMapRef` / `currentRingDataRef` / `currentNodeAnglesRef`
- Ring rotation on selection: `rotateToSelection` → `computeRotatedPositions` → `animateRingRotation` (requestAnimationFrame arc interpolation)
- Labels are drawn on a canvas overlay (`src/utils/graphLabels.ts`), not as Cytoscape labels: fixed screen size, overlaps skipped, priority order from `labelIdsRef` (null = PM + departments). Text is the element's `shortName`, falling back to `name`
- Camera: `focusCamera` frames the selected node with its parents and children; a `ResizeObserver` keeps the view centred when panes open, close or resize
- Node animation: **single-object form** `n.animate({ position, duration, easing } as any)` — two-argument form doesn't work reliably
- After `cy.add()` (re-adding removed nodes), always use `setTimeout(fn, 0)` before animating — Cytoscape needs a tick to register re-added nodes
- Two separate jurisdiction effects: (1) deselect effect `[jurisdictionIds, selectedElementId, onDeselect]`, (2) graph-restructure effect `[jurisdictionIds]` only — keeping them separate prevents spurious re-runs overwriting `removedElementsRef`

## GravityView architecture (`src/components/GravityView.tsx`)

- Same props as FullView; same node/edge building (no `position` property — Cola assigns positions)
- Cola layout: `infinite: false` (runs to convergence then stops), `flow: { axis: 'y', minSeparation: 60 }`
- Edge lengths weighted by tier difference: `80 + |srcTier - tgtTier| * 20`
- No ring rotation; `layoutRef` holds current Cola layout instance
- Jurisdiction filter: stop layout → restore removed nodes → remove non-matching → re-run Cola
- CSS class prefixes: `gv-previewed`, `gv-selected` (vs `fv-` in FullView)

---

## Component conventions

- Styling is layered (see "Colours and styles" below): tokens → shared classes → a component `.css` file only for what is particular to that component, with class names prefixed by component slug (e.g. `jurisdiction-`)
- Only the three chart views take a `darkMode` prop (Cytoscape and canvas can't read CSS variables); everything else follows the tokens
- Mobile detection: `window.matchMedia('(max-width: 768px) and (pointer: coarse)')` — touch devices only, not narrow desktop
- Memoisation: functions passed as props to Cytoscape views should be `useCallback`; arrays that are dependency-compared should be `useMemo`
- `applyHighlightFilter` + `highlightNode` are `useCallback` in both graph views — stable refs needed for Cytoscape event handlers

---

## Cross-cutting architecture

### Panels and header (`App.tsx` / `App.css`)

Five panels share a flex row via CSS `order`: `category-pane` (1, CategoryInfo/TagInfo), `element-pane` (2, ElementDetails), `chart-container` (3, chart + view toggle), `search-panel` (4, SearchPane), `info-panel` (5, InfoPane/CategoriesPane). The view toggle sits absolutely inside `.chart-container`, not inside any chart component. On desktop (>1024px) each side pane has a `PaneResizer` drag handle rendered as a flex sibling sharing the pane's `order` (after left panes, before right panes, since panes are scroll containers); widths live in `paneWidths` state (for the current visit only) and apply via the `--pane-width` CSS variable. Double-click/Enter resets. Header buttons (Dark, Help, Categories, Search) are mutually exclusive. No Redux/React Query: state lives in `App.tsx` and component `useState`.

### URL state

`src/utils/urlState.ts` maps `el`, `view`, `tab` and `territory` query params to `App` state (defaults omitted, invalid values ignored). One effect in `App.tsx` writes the URL: element/view/territory changes push a history entry, tab changes replace it; `popstate` restores. Change the selection and filter in the **same** batch (`changeTerritory`, `selectElement`) — leaving an element selected that the filter excludes would add a broken Back step. The details breadcrumb route comes from `src/utils/breadcrumb.ts`.

### Dark mode

Follows `prefers-color-scheme` until the toggle is used (`darkOverride`, current visit only).

**No client-side storage:** the site deliberately uses no cookies, `localStorage`, `sessionStorage` or analytics. Don't add any without asking.

`darkMode` boolean on `App` puts `.app-dark` on the root `.app` div, which swaps the token values in `src/styles/tokens.css`. Don't write `.app-dark .something` rules: use a token, and if none fits add one with both a light and a dark value. Chart views call `chartTheme(darkMode)` from `utils/colors.ts`. Focus-view (OrgChart) node labels stay `#333` in both modes because node fills don't change.

### Colours and styles

Never repeat a colour, text size or corner radius in a component: refer to one of these.

| File | Holds |
|------|-------|
| `src/styles/tokens.css` | Every interface colour (light and dark side by side), text size, radius and shadow, as CSS variables: `--text-muted`, `--surface-card`, `--border`, `--accent`, `--font-sm`, `--radius-md`, … |
| `src/styles/shared.css` | Pieces used in more than one place: `.element-header`, `.close-button-header`, `.section-label`, `.list-card`, `.count-badge`, `.pill`, `.badge`, `.switch-button`, `.external-link`, `.link-button`, `.chart-btn`, `.chart-hint`, `.tooltip`, `.data-section`, `.data-table`, … |
| `src/utils/colors.ts` | `ELEMENT_STYLES`: label, fill, border and shape of each element type, used by all three charts, the legend and icons. Also `CHART_COLOURS`, `chartTheme()` and `SERIES_COLOURS` (pies) |
| `src/components/ElementShape.tsx`, `Legend.tsx` | Draw those shapes; the legend is generated from `ELEMENT_STYLES` |

- `main.tsx` imports tokens, then `index.css`, then shared, then `App`, so component CSS can override shared classes.
- Pills take their colour from an inline `--pill-colour`; list cards take an inline `borderLeftColor`. Coloured text is mixed towards black or white with `--tint-strength` / `--tint-towards` so it stays readable in both modes.
- Tag colours are data and stay in `data/elements.ts`.

### Element data

`elements.ts` is a `Record<string, GovElement>`; IDs are unique kebab-case. There is **no `childIds`** field — children are computed at load via `getChildIds`, `getSecondaryChildIds`, `getConnectedElements`; only set `parentIds` (and optionally `secondaryParentIds`). `secondaryParentIds` renders as dashed edges labelled "also leads"/"also sponsors" (used for junior ministers leading departments alongside the Secretary of State).

### FullView tiers and hover

Tier 0 PM; 1 Cabinet ministers; 2 junior ministers; 3 ministerial/non-ministerial departments; 4 agencies + division-directorates; 5+ BFS distance from any tier 1–4 node. Ring radii 180/330/520/720/940/1160/… px. With nothing selected, the PM and departments are labelled; hover highlights the node, its full ancestor chain and direct children, dimming the rest to 12%. On mouseout `restoreHighlight` returns to the selected element, search matches or full chart.

### Search → graph highlight

Matching and ranking live in `src/utils/search.ts` (name, ID, holder, role and description, plus the element's optional `shortName`, `aliases`, `formerNames` and `topics`).

`SearchPane` emits `onResultsChange(ids)` (`null` when nothing is searched for); `App` stores it as `searchHighlightIds` and passes it as `highlightIds` to the graph views (only while `searchOpen`). On non-null, non-matching nodes are dimmed, matches get labels and edges are hidden. Selecting an element takes over from the search matches as the resting state (`restoreHighlight`) until the search next changes. `searchActiveRef` is a ref (not state) so handlers registered at mount avoid stale closures.

### Budget and staff data

- `budgets-oscar.json` is generated by `scripts/extract-oscar.mjs` from HM Treasury OSCAR xlsx — never hand-edit. Figures are £ thousands; don't convert. `BODY_LABEL_TO_ELEMENT` in the script gives body lines an `elementId` for pie-click navigation.
- `staffing.ts` is per-element history (`StaffProfile[]` with `year`, `grades`, `orgs[]`, `professions`). Latest data: Civil Service Statistics 2026 (31 March 2026), with 2025 retained. Figures are rounded to nearest 5; cells <5 are suppressed (shown as 0). `orgId` in `orgs[]` must match an element ID or be `''`. Sub-org profiles are not duplicated: `getStaffProfile(elementId)` searches parent `orgs[]` at runtime.
- `powers.ts` profile keys must match element IDs exactly (`'pm'`, `'treasury'`, not `'hm-treasury'`).

### Mobile

Header buttons are hidden and replaced by a fixed bottom nav (Help, Categories, Search, Details when selected); the view switch, territory and dark toggle stay in the chart toolbar, which wraps to keep clear of the random and reset buttons. Tapping a node previews it in the selection chip, but opening a search result goes straight to its details. The element pane is a draggable bottom sheet (`closed` | `partial` | `full`). Cytoscape handles touch pan/zoom.

### Tab bar and charts

- `ElementDetails.tsx` tab bar is sticky at the top of the scrolling pane (bleeds into side padding via `--pane-pad-x`); tabs are equal-width (`flex: 1 1 0`) with the count stacked under the label so they never overflow; arrow/Home/End keys switch tabs (roving `tabIndex`); `selectTab` scrolls back to the tab content top if the bar is pinned. Active indicator is `box-shadow: inset 0 -2px 0` (no layout shift); height `3rem`; tabs without data are hidden, as are Budget, Staff and Org for `category === 'official'` (`currentTab` falls back to Info), and the whole bar is hidden when only Info remains. Links to other elements inside the pane go through `openRelated`, which moves focus to the new heading.
- `BudgetTab`/`StaffTab` pies use Recharts `<Pie data={activePieData}>` with swapped data (no remount) for transitions. Click handler: `onClick={(data: any) => data?.elementId && onSelectElement?.(data.elementId)}` — `PieSectorDataItem` doesn't match the real payload, so keep `any`. Staff pie collapses entries under 2% into a grey "Other" slice; the legend still lists them.
- `OrgTab` renders a collapsible tree from the flat `reportsTo` post array; initial state collapses nodes whose best child grade is SCS2 or lower (so only SCS4/SCS3 levels show by default). The `organogramProfiles` key must match the element ID in `elements.ts`.

### Style

Component CSS is co-located. Breakpoints in `App.css`: panel width 350px → 420px at 1600px → 480px at 1920px. UK Gov blue `#003366`/`#004d99` header; element colours in `utils/colors.ts`.

---

## Project skills (`.claude/skills/`)

Use these for data work rather than ad-hoc edits:

- `manage-elements` — add/update/rename/move/remove elements in `elements.ts`, including cross-file references
- `add-powers-data` — add/update `powers.ts` profiles
- `refresh-budget-data` — new OSCAR workbook → `budgets-oscar.json`
- `civil-service-stats-refresh` — new Civil Service Statistics release → `staffing.ts`
- `add-organogram-data` — new senior organogram CSV → `organograms.ts`

---

## Troubleshooting

- **Hover highlight broken after search:** `searchActiveRef.current` should be `false` when `highlightIds` is `null`; it's set in the `useEffect` watching `highlightIds`.
- **Power card missing:** key in `powerProfiles` must equal the element ID.
- **Staff pie missing for a sub-org:** check `effectiveView` in `StaffTab.tsx` falls back to `'grade'` when `orgs.length === 0`.
- **Staff row not clickable:** `orgId` must match an element ID.
- **Budget pie slice not navigating:** body label must be in `BODY_LABEL_TO_ELEMENT`; re-run the extract script.
- **Sticky tab bar shows content at its sides:** the scroll container must set `--pane-pad-x` to match its horizontal padding (`.details-panel`, `.bottom-sheet-content`).

---

## Build & deploy

```bash
npm run dev       # local dev server
npm run build     # TypeScript check + Vite production build
```

Deployed to Cloudflare Pages. Build output: `dist/`.

The chunk size warning (`> 500 kB`) on build is expected and harmless — Cytoscape + Recharts are large.
