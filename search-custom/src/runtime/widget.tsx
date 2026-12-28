/** @jsx jsx */
import { React, jsx, type AllWidgetProps, DataSourceManager, DataSourceComponent } from 'jimu-core'
import { JimuMapViewComponent, type JimuMapView } from 'jimu-arcgis'
// Registers <arcgis-search> through Experience Builder's shared bundle (nothing is bundled here).
import 'arcgis-map-components'
import FeatureLayer from 'esri/layers/FeatureLayer'
import Color from 'esri/Color'
import * as reactiveUtils from 'esri/core/reactiveUtils'
import Portal from 'esri/portal/Portal'
import {
    type IMConfig,
    CustomPopupMode,
    CustomSourceKind,
    type CustomSearchConfig,
    type CustomSearchSource
} from '../config'
import {
    buildArcadeExpression,
    buildLookupRuleHtml,
    applyTokens
} from './custom-search'
import { beacon } from '../shared/beacon'
import type { BeaconHandle } from '../shared/beacon'
import { installA11yPatch } from '../shared/a11y-patch'
import './widget.scss'
import __i18nDefaults from './translations/default'
import { __setIntl, __tc } from './i18n-t'
let __i18nIntl: any = null
/** Module translator: app language via the widget intl, English from default.ts, {name} values filled. */
const __t = (id: string, values?: { [key: string]: any }): string => {
  const msg: string = (__i18nDefaults as any)[id] ?? id
  if (__i18nIntl && typeof __i18nIntl.formatMessage === 'function') {
    try { return __i18nIntl.formatMessage({ id, defaultMessage: msg }, values) } catch (e) { }
  }
  return msg.replace(/\{(\w+)\}/g, (m: string, k: string) => (values && values[k] != null ? String(values[k]) : m))
}


const { useEffect, useRef, useState } = React

/* ----------------------------------------------------------------------------
   <arcgis-search> in place of the Search widget class (deprecated in SDK 5.0).
   ---------------------------------------------------------------------------- */

// The rest of this file keeps the option names the Search widget class used.
// On <arcgis-search> these booleans are inverted ("...Disabled"), so every
// option is set through setSearchOption.
const INVERTED_SEARCH_PROPS: { [option: string]: string } = {
    includeDefaultSources: 'includeDefaultSourcesDisabled',
    autoSelect: 'autoSelectDisabled',
    searchAllEnabled: 'searchAllDisabled',
    resultGraphicEnabled: 'resultGraphicDisabled',
    locationEnabled: 'locationDisabled',
    suggestionsEnabled: 'suggestionsDisabled',
    autoNavigate: 'autoNavigateDisabled',
    popupEnabled: 'popupDisabled'
}
const setSearchOption = (el: any, option: string, value: any): void => {
    const inverted = INVERTED_SEARCH_PROPS[option]
    if (inverted) el[inverted] = !value
    else el[option] = value
}

// Resolves once <arcgis-search> is registered. Rejects after 15 seconds so a
// missing component shows the "could not be created" message, not a blank box.
const whenSearchComponent = (): Promise<void> => new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { reject(new Error('arcgis-search is not registered')) }, 15000)
    customElements.whenDefined('arcgis-search').then(
        () => { clearTimeout(timer); resolve() },
        (e) => { clearTimeout(timer); reject(e) }
    )
})

// The component renders in its own shadow root, where widget.scss cannot
// reach. These rules carry over the widget.scss rules that styled the Search
// widget's own frame (.esri-search -> .root, .esri-search__container ->
// .container, .esri-search__form -> .form). They key off classes set on the
// element, and read the --sc-* custom properties from .search-styled, which
// inherit into the shadow root.
const SEARCH_SHADOW_CSS = `
:host(.sc-in-widget) { display: block; width: 100% !important; }
:host(.sc-in-widget) .root,
:host(.sc-in-widget) .container { width: 100% !important; background-color: #ffffff !important; }
:host(.sc-in-widget:not(.bar-default)) .form:focus-within { box-shadow: 0 0 0 2px var(--sc-accent) !important; }

:host(.sc-in-widget.bar-square) .root,
:host(.sc-in-widget.bar-square) .container,
:host(.sc-in-widget.bar-square) .form { border-radius: 0 !important; }
:host(.sc-in-widget.bar-square) .form { border: 1px solid #b7bcc0 !important; }

:host(.sc-in-widget.bar-curve) .root,
:host(.sc-in-widget.bar-curve) .container,
:host(.sc-in-widget.bar-curve) .form { border-radius: var(--r) !important; overflow: hidden !important; }
:host(.sc-in-widget.bar-curve) .form { border: 1px solid #c7ccd0 !important; }

:host(.sc-in-widget.bar-linear) .root,
:host(.sc-in-widget.bar-linear) .container,
:host(.sc-in-widget.bar-linear) .form { border-radius: 0 !important; box-shadow: none !important; }
:host(.sc-in-widget.bar-linear) .form { border: none !important; border-bottom: 2px solid #9aa0a6 !important; background: transparent !important; }
:host(.sc-in-widget.bar-linear) .form:focus-within { box-shadow: none !important; border-bottom-color: var(--sc-accent) !important; }

:host(.sc-in-widget.bar-floating) .root,
:host(.sc-in-widget.bar-floating) .container,
:host(.sc-in-widget.bar-floating) .form { border-radius: var(--r) !important; overflow: hidden !important; }
:host(.sc-in-widget.bar-floating) .form { border: 1px solid rgba(0, 0, 0, 0.06) !important; box-shadow: 0 2px 10px rgba(0, 0, 0, 0.18), 0 1px 2px rgba(0, 0, 0, 0.10) !important; background: #ffffff !important; transition: box-shadow 0.15s ease !important; }
:host(.sc-in-widget.bar-floating) .form:focus-within { box-shadow: 0 4px 16px rgba(0, 0, 0, 0.22), 0 0 0 2px var(--sc-accent) !important; }

:host(.sc-in-widget.bar-soft) .root,
:host(.sc-in-widget.bar-soft) .container,
:host(.sc-in-widget.bar-soft) .form { border-radius: var(--r) !important; overflow: hidden !important; }
:host(.sc-in-widget.bar-soft) .form { border: 1px solid transparent !important; background: #eef1f4 !important; }
:host(.sc-in-widget.bar-soft) .form:focus-within { background: #ffffff !important; box-shadow: 0 0 0 2px var(--sc-accent) !important; }

@media (prefers-reduced-motion: reduce) {
  :host(.sc-in-widget) .form { transition: none !important; }
}
`

// Adds SEARCH_SHADOW_CSS to the component's shadow root. Best-effort: with no
// shadow root the search still works, with the component's default look.
const styleSearchElement = (el: any): void => {
    try {
        const root: any = el?.shadowRoot
        if (!root || root.__scStyled) return
        root.__scStyled = true
        try {
            const sheet = new CSSStyleSheet()
            sheet.replaceSync(SEARCH_SHADOW_CSS)
            root.adoptedStyleSheets = [...(root.adoptedStyleSheets || []), sheet]
        } catch {
            const style = document.createElement('style')
            style.textContent = SEARCH_SHADOW_CSS
            root.appendChild(style)
        }
    } catch { /* noop */ }
}

// Mirrors the bar-* look class from the .search-styled wrapper onto the
// element so SEARCH_SHADOW_CSS can key off it.
const setSearchBarClass = (el: any, barStyle: string, inWidget: boolean): void => {
    try {
        const keep = Array.from(el.classList as DOMTokenList).filter((c: string) => c !== 'sc-in-widget' && !c.startsWith('bar-'))
        el.className = keep.concat(inWidget ? ['sc-in-widget', `bar-${barStyle || 'default'}`] : []).join(' ')
    } catch { /* noop */ }
}

// Takes the element off the map / out of the widget and destroys it.
// el.remove() covers the <arcgis-map> slot path; view.ui.remove covers the fallback.
const disposeSearchElement = (el: any, view: any, dockOnMap: boolean): void => {
    if (!el) return
    try { if (dockOnMap && el.__scDockedViaUi) view?.ui?.remove(el) } catch { /* noop */ }
    // destroy() returns a promise on the component
    try { Promise.resolve(el.destroy && el.destroy()).catch((): void => undefined) } catch { /* noop */ }
    try { el.remove() } catch { /* noop */ }
}

const Widget = (props: AllWidgetProps<IMConfig>) => {
  __setIntl((props as any).intl)
  __i18nIntl = (props as any).intl
    const { useMapWidgetIds, config } = props
    // The <arcgis-search> element (null until it is built).
    const searchWidgetRef = useRef<any>(null)
    const searchContainerRef = useRef<HTMLDivElement | null>(null)
    const [jimuMapView, setJimuMapView] = useState<JimuMapView | null>(null)
    const [statusMsg, setStatusMsg] = useState<string>(__t("initializing"))
    const [history, setHistory] = useState<string[]>([])
    const [showHistory, setShowHistory] = useState(false)
    const [dsReadyTick, setDsReadyTick] = useState(0)
    const historyRef = useRef<string[]>([])
    const panelRef = useRef<HTMLDivElement | null>(null)
    const focusedRef = useRef<boolean>(false)
    const termWatchRef = useRef<any>(null)
    const suppressUntilRef = useRef<number>(0)
    // Live navigation + history options read by the Search handlers at call time,
    // so changing them never forces a destroy/rebuild of the widget.
    const navRef = useRef<any>({})
    const histCfgRef = useRef<any>({})
    const beaconRef = useRef<BeaconHandle | null>(null)
    // Spatial lookup in flight; aborted when a new result is selected or the search is rebuilt/unmounted.
    const lookupAbortRef = useRef<AbortController | null>(null)
    // Map move in flight; aborted when a new one starts or the search is rebuilt/unmounted.
    const goToAbortRef = useRef<AbortController | null>(null)
    const goToCancellable = (v: any, target: any, opts: any): Promise<any> => {
        try { goToAbortRef.current?.abort() } catch { /* noop */ }
        const ctrl = new AbortController()
        goToAbortRef.current = ctrl
        try {
            return Promise.resolve(v.goTo(target, { ...(opts || {}), signal: ctrl.signal })).catch((e: any) => {
                if (e?.name !== 'AbortError' && !ctrl.signal.aborted) console.error('[Search Custom] goTo failed:', e)
            })
        } catch (e) { console.error('[Search Custom] goTo failed:', e); return Promise.resolve() }
    }

    useEffect(() => { beaconRef.current = beacon.init(props) }, [])

    // Shared accessibility patch for Esri's own markup (see shared/a11y-patch.ts).
    // Installs once per page no matter how many widgets call it.
    useEffect(() => { installA11yPatch() }, [])

    // Plain JS copy of the immutable config block.
    const custom: CustomSearchConfig | undefined = config?.customConfig
        ? (config.customConfig as any).asMutable
            ? (config.customConfig as any).asMutable({ deep: true })
            : (config.customConfig as any)
        : undefined

    // Keep the live option refs current on every render (cheap object assigns).
    navRef.current = {
        autoNavigate: custom?.autoNavigate !== false,
        fitToExtent: custom?.navigateMode === 'extent',
        zoomScale: custom?.defaultZoomScale ?? 1000,
        zoomGoToOpts: { animate: custom?.zoomAnimate === true, duration: custom?.zoomDuration },
        openPopupOnSelect: custom?.popupOpenOnSelect !== false
    }
    histCfgRef.current = {
        enabled: !!custom?.searchHistoryEnabled,
        max: Math.max(1, custom?.searchHistoryMax ?? 5)
    }

    // --- Recent-search history (browser localStorage, per widget instance) ---
    const storageKey = `search-custom-history:${props.id}`
    const loadHistory = (): string[] => {
        try { const r = window.localStorage.getItem(storageKey); return r ? JSON.parse(r) : [] } catch { return [] }
    }
    const saveHistory = (arr: string[]) => {
        try { window.localStorage.setItem(storageKey, JSON.stringify(arr)) } catch { /* storage unavailable */ }
    }
    const pushHistory = (term: string) => {
        const clean = (term || '').trim()
        if (!clean) return
        setHistory(prev => {
            const next = [clean, ...prev.filter(t => t !== clean)].slice(0, histCfgRef.current.max)
            saveHistory(next)
            return next
        })
    }
    const clearHistory = () => {
        beaconRef.current?.action('clear-history')
        setHistory([])
        try { window.localStorage.removeItem(storageKey) } catch { /* noop */ }
    }
    const runHistorySearch = (term: string) => {
        beaconRef.current?.action('search-recent')
        const w = searchWidgetRef.current as any
        if (!w) return
        try { w.searchTerm = term; w.search(term) } catch { /* noop */ }
    }
    const selectHistory = (term: string) => {
        setShowHistory(false)
        runHistorySearch(term)
    }

    // Whether the search box is currently empty. Reads the search component's own
    // searchTerm rather than the DOM input, because the input is rendered
    // inside a Calcite shadow DOM that querySelector cannot see.
    const isBoxEmpty = (): boolean => {
        const term = (searchWidgetRef.current as any)?.searchTerm
        return !term || !String(term).length
    }
    const openHistoryIfEligible = () => {
        // Don't reopen right after a term change (clearing via ✕, typing, or
        // selecting), so those actions can never pop the dropdown back up.
        if (Date.now() < suppressUntilRef.current) return
        if (histCfgRef.current.enabled && historyRef.current.length > 0 && isBoxEmpty()) {
            setShowHistory(true)
        }
    }

    // Keep a ref copy of history so DOM focus listeners (attached once) see the
    // current list without being re-bound on every change.
    historyRef.current = history

    // Load any saved history once on mount.
    useEffect(() => {
        setHistory(loadHistory())
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [storageKey])

    // Show recent searches ONLY when the user focuses the search text box (and it
    // is empty); hide on any click outside the box, on tab-away, and on any change
    // to the search term (handled by the searchTerm watch in the attach effect).
    useEffect(() => {
        const c = searchContainerRef.current
        if (!c) return
        const onFocusIn = () => { focusedRef.current = true; openHistoryIfEligible() }
        const onFocusOut = (e: any) => {
            // Keep open if focus is moving into the dropdown itself (keyboard nav).
            const next = e?.relatedTarget as Node | null
            if (next && panelRef.current && panelRef.current.contains(next)) return
            focusedRef.current = false
            setShowHistory(false)
        }
        // Click-outside-to-close: any pointer press that is neither in the search
        // box nor in the dropdown collapses it. Keeps the dropdown non-invasive.
        const onDocPointerDown = (ev: any) => {
            const t = ev?.target as Node | null
            if (!t) return
            if (c.contains(t)) return
            if (panelRef.current && panelRef.current.contains(t)) return
            setShowHistory(false)
        }
        c.addEventListener('focusin', onFocusIn)
        c.addEventListener('focusout', onFocusOut)
        document.addEventListener('pointerdown', onDocPointerDown, true)
        return () => {
            c.removeEventListener('focusin', onFocusIn)
            c.removeEventListener('focusout', onFocusOut)
            document.removeEventListener('pointerdown', onDocPointerDown, true)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    // Parts of the config that require destroying and rebuilding the Search
    // widget. Simple toggles (incl. all of the Result-navigation options and
    // search history) are applied live below WITHOUT a rebuild.
    const structuralKey = JSON.stringify({
        enabled: custom?.enabled,
        popupMode: custom?.popupMode,
        popupOptions: custom?.popupOptions,
        sources: custom?.sources,
        urlRules: custom?.urlRules,
        lookupRules: custom?.lookupRules,
        popupTitleTemplate: custom?.popupTitleTemplate,
        arcadeFieldsToExclude: custom?.arcadeFieldsToExclude,
        arcadeMode: custom?.arcadeMode,
        arcadeExpression: custom?.arcadeExpression,
        spatialPopupTitle: custom?.spatialPopupTitle,
        includeDefaultSources: custom?.includeDefaultSources,
        defaultZoomScale: custom?.defaultZoomScale,
        placement: custom?.placement,
        mapPosition: custom?.mapPosition
    })

    useEffect(() => {
        const hasMap = !!(useMapWidgetIds && useMapWidgetIds.length)
        const view = jimuMapView?.view

        if (!searchContainerRef.current) { setStatusMsg(''); return }
        if (!hasMap) { setStatusMsg(__t("noMapLinkedOpenThisWidget")); return }
        if (!custom || custom.enabled === false) { setStatusMsg(__t("customSearchIsTurnedOffIn")); return }
        if (!view) { setStatusMsg(''); return }

        setStatusMsg('')

        const dockOnMap = (custom.placement || 'widget') === 'map'

        // Defensive: clear any prior instance so we never stack two search boxes.
        if (searchWidgetRef.current) {
            disposeSearchElement(searchWidgetRef.current, view, dockOnMap)
            searchWidgetRef.current = null
        }
        if (searchContainerRef.current) {
            try { searchContainerRef.current.innerHTML = '' } catch { /* noop */ }
        }

        let cancelled = false
        // Undo steps for anything this build changed outside the widget (shared popup
        // options, web map layer popups). Run in reverse on rebuild and unmount.
        const restores: Array<() => void> = []

        const attach = async () => {
            if (cancelled || !searchContainerRef.current) return
            try {

                const popupMode = custom.popupMode || CustomPopupMode.None
                const urlRules = custom.urlRules || []

                // EB 1.21 migrated the map to the <arcgis-map> web component and the
                // Popup widget to <arcgis-popup>, so jimuMapView.view.popup is no longer
                // available there. Resolve the popup target once: the web component's
                // popupElement on 1.21+, otherwise the classic view.popup. Everything
                // below uses these, so the widget runs on both 1.20 and 1.21.
                const mapComponent: any = (jimuMapView as any)?.mapComponent
                const popupTarget: any = mapComponent?.popupElement ?? (view as any)?.popup

                // Apply developer-configured MapView popup display options (docking,
                // collapse, visible elements, highlight, navigation, inline actions).
                // These configure the shared popup, so they affect popups opened by
                // the search results.
                if (popupMode !== CustomPopupMode.None && popupTarget && custom.popupOptions) {
                    try {
                        const po: any = custom.popupOptions
                        const popup: any = popupTarget
                        // Save the map's own popup settings so they come back on rebuild/unmount.
                        const prev: { [k: string]: any } = {}
                        for (const k of ['dockEnabled', 'dockOptions', 'collapseEnabled', 'highlightEnabled', 'autoOpenEnabled', 'maxInlineActions', 'visibleElements']) {
                            const v = popup[k]
                            prev[k] = (v && typeof v === 'object') ? { ...v } : v
                        }
                        restores.push(() => {
                            for (const k of Object.keys(prev)) {
                                if (prev[k] === undefined) continue
                                try { popup[k] = prev[k] } catch { /* noop */ }
                            }
                        })
                        if (po.dockEnabled != null) popup.dockEnabled = po.dockEnabled
                        popup.dockOptions = {
                            ...(popup.dockOptions || {}),
                            buttonEnabled: po.dockButton !== false,
                            position: po.dockPosition || 'auto',
                            breakpoint: po.dockBreakpoint !== false
                        }
                        if (po.collapseEnabled != null) popup.collapseEnabled = po.collapseEnabled
                        if (po.highlightEnabled != null) popup.highlightEnabled = po.highlightEnabled
                        if (po.autoOpenEnabled != null) popup.autoOpenEnabled = po.autoOpenEnabled
                        if (po.maxInlineActions != null) popup.maxInlineActions = po.maxInlineActions
                        popup.visibleElements = {
                            ...(popup.visibleElements || {}),
                            closeButton: po.visibleCloseButton !== false,
                            collapseButton: po.visibleCollapseButton !== false,
                            featureNavigation: po.visibleFeatureNavigation !== false,
                            heading: po.visibleHeading !== false,
                            actionBar: po.visibleActionBar !== false,
                            spinner: po.visibleSpinner !== false
                        }
                    } catch { /* popup options are best-effort */ }
                }

                let sharedExpression = ''
                try {
                    sharedExpression = (custom.arcadeMode === 'custom' && custom.arcadeExpression && custom.arcadeExpression.trim())
                        ? custom.arcadeExpression
                        : buildArcadeExpression(custom)
                } catch (e) {
                    console.error('[Search Custom] Could not build the Arcade popup expression; using a minimal fallback.', e)
                    sharedExpression = '"See attributes."'
                }

                const makeTemplate = (expression: string) => ({
                    title: __tc(custom.popupTitleTemplate, "location"),
                    content: [{ type: 'expression', expressionInfo: { name: 'arcadePopup', expression } }]
                })

                // Build a feature layer for a source, honoring an optional per-source Arcade.
                const inheritWebMap = popupMode === CustomPopupMode.InheritWebMap
                const layerFromUrl = (url: string, template: any): FeatureLayer => new FeatureLayer({
                    url,
                    outFields: ['*'],
                    popupEnabled: !!template || inheritWebMap,
                    // Service-URL layers have no web map popup to inherit, so let the SDK
                    // auto-build a field popup when inheriting.
                    ...(inheritWebMap && !template ? { defaultPopupTemplateEnabled: true } : {}),
                    ...(template ? { popupTemplate: template } : {})
                })

                // A web map layer is shared with the rest of the app: remember its popup
                // state before changing it so the rebuild/unmount puts it back.
                const rememberLayerPopup = (lyr: any): void => {
                    if (!lyr || lyr.__scPopupSaved) return
                    const saved = { popupEnabled: lyr.popupEnabled, popupTemplate: lyr.popupTemplate }
                    lyr.__scPopupSaved = true
                    restores.push(() => {
                        try { lyr.popupTemplate = saved.popupTemplate; lyr.popupEnabled = saved.popupEnabled } catch { /* noop */ }
                        try { delete lyr.__scPopupSaved } catch { /* noop */ }
                    })
                }

                const buildLayerForSource = (s: CustomSearchSource): FeatureLayer | null => {
                    let template: any = null
                    if (popupMode === CustomPopupMode.LayerTemplate) {
                        template = (s.popupArcade && s.popupArcade.trim())
                            ? makeTemplate(s.popupArcade)
                            : makeTemplate(sharedExpression)
                    }
                    // EB data source: resolve to the underlying layer via DataSourceManager.
                    if (s.kind === CustomSourceKind.DataSource) {
                        try {
                            const ds: any = s.dataSourceId
                                ? DataSourceManager.getInstance().getDataSource(s.dataSourceId)
                                : null
                            if (!ds) return null
                            // Inherit mode: use the web map's own layer instance so its
                            // configured popupTemplate comes along untouched.
                            if (inheritWebMap && ds.layer) {
                                rememberLayerPopup(ds.layer)
                                ds.layer.popupEnabled = true
                                return ds.layer
                            }
                            const url: string | undefined = ds.url || ds.getDataSourceJson?.()?.url
                            if (url) return layerFromUrl(url, template)
                            if (ds.layer) {
                                const lyr = ds.layer
                                if (template || inheritWebMap) rememberLayerPopup(lyr)
                                if (template) { lyr.popupTemplate = template; lyr.popupEnabled = true }
                                else if (inheritWebMap) { lyr.popupEnabled = true }
                                return lyr
                            }
                            return null
                        } catch { return null }
                    }
                    return layerFromUrl(s.url, template)
                }

                const symbolFrom = (rs: any) => ({
                    type: 'simple-marker',
                    color: new Color(rs.color || [255, 0, 0, 0.6]),
                    size: rs.size ?? 8
                })

                const buildSource = (s: CustomSearchSource): any => {
                    const shared: any = { name: s.name, placeholder: s.placeholder }
                    if (s.prefix) shared.prefix = s.prefix
                    if (s.suffix) shared.suffix = s.suffix
                    if (s.minSuggestCharacters != null) shared.minSuggestCharacters = s.minSuggestCharacters
                    if (s.suggestionsEnabled != null) shared.suggestionsEnabled = s.suggestionsEnabled
                    if (s.withinViewEnabled != null) shared.withinViewEnabled = s.withinViewEnabled
                    if (s.filterWhere) shared.filter = { where: s.filterWhere }
                    if (s.resultSymbol) shared.resultSymbol = symbolFrom(s.resultSymbol)

                    if (s.kind === CustomSourceKind.Geocode) {
                        const src: any = {
                            ...shared,
                            url: s.url,
                            singleLineFieldName: s.singleLineFieldName || 'SingleLine',
                            maxSuggestions: s.maxSuggestions ?? 10,
                            maxResults: s.maxResults ?? 5,
                            suggest: s.suggest ?? true,
                            outFields: s.outFields || ['*']
                        }
                        if (s.countryCode) src.countryCode = s.countryCode
                        if (s.categories && s.categories.length) src.categories = s.categories
                        if (s.searchTemplate) src.searchTemplate = s.searchTemplate
                        if (s.locationType) src.locationType = s.locationType
                        return src
                    }
                    const layer = buildLayerForSource(s)
                    if (!layer) return null
                    return {
                        ...shared,
                        layer,
                        searchFields: s.searchFields || [],
                        displayField: s.displayField || (s.searchFields && s.searchFields[0]),
                        exactMatch: s.exactMatch ?? false,
                        outFields: s.outFields || ['*'],
                        zoomScale: s.zoomScale ?? (custom.defaultZoomScale ?? 1000)
                    }
                }

                // Resolve search sources. When the widget has none configured, load the
                // portal's default geocoder(s) EXPLICITLY from props.portalUrl instead of
                // relying on the Search widget's implicit includeDefaultSources. The implicit
                // path needs a loaded portalSelf, which a deployed app does not always have
                // ("No portal info" in the console), so it silently yields zero sources and no
                // search box, even though it works in Developer Edition where you are signed
                // in. EB always provides props.portalUrl, so loading the portal ourselves
                // works deployed. If the portal cannot be read we fall back to the old
                // implicit default sources so nothing regresses.
                let sources = (custom.sources || []).map(buildSource).filter(Boolean)
                let useDefaultSources = custom.includeDefaultSources ?? false

                if (sources.length === 0) {
                    try {
                        const portal = new Portal(props.portalUrl ? { url: props.portalUrl } : {})
                        await portal.load()
                        if (cancelled || !searchContainerRef.current) return
                        const geocoders: any[] = (portal as any)?.helperServices?.geocode || []
                        sources = geocoders
                            .filter((g: any) => g && g.url)
                            .map((g: any) => ({
                                url: g.url,
                                singleLineFieldName: g.singleLineFieldName || 'SingleLine',
                                name: g.name || 'Address',
                                placeholder: __tc(custom.allPlaceholder, "search")
                            }))
                    } catch (e) {
                        console.error('[Search Custom] Could not load portal geocoders from portalUrl:', e)
                    }
                    // Last-ditch: let the Search widget try its own default sources.
                    if (sources.length === 0) useDefaultSources = true
                }

                const searchOptions: any = {
                    view,
                    includeDefaultSources: useDefaultSources,
                    sources
                }
                if (custom.allPlaceholder) searchOptions.allPlaceholder = custom.allPlaceholder
                if (custom.autoSelect != null) searchOptions.autoSelect = custom.autoSelect
                if (custom.searchAllEnabled != null) searchOptions.searchAllEnabled = custom.searchAllEnabled
                if (custom.resultGraphicEnabled != null) searchOptions.resultGraphicEnabled = custom.resultGraphicEnabled
                if (custom.locationEnabled != null) searchOptions.locationEnabled = custom.locationEnabled
                if (custom.suggestionsEnabled != null) searchOptions.suggestionsEnabled = custom.suggestionsEnabled
                if (custom.minSuggestCharacters != null) searchOptions.minSuggestCharacters = custom.minSuggestCharacters
                if (custom.maxResults != null) searchOptions.maxResults = custom.maxResults
                if (custom.maxSuggestions != null) searchOptions.maxSuggestions = custom.maxSuggestions
                if (custom.initialSearchTerm) searchOptions.searchTerm = custom.initialSearchTerm
                if (custom.activeSourceIndex != null) {
                    // activeSourceIndex is applied AFTER construction (below) and live,
                    // never in the constructor: post-construction assignment is more
                    // reliable for -1 (All sources), and keeping it out of the rebuild key
                    // means changing it never tears the Search down.
                }
                if (custom.autoNavigate != null) searchOptions.autoNavigate = custom.autoNavigate

                if (popupMode === CustomPopupMode.SpatialLookup) {
                    searchOptions.popupEnabled = true
                } else {
                    searchOptions.popupEnabled = inheritWebMap ? true : (custom.popupEnabled !== false)
                    searchOptions.goToOverride = (v: any, goToParams: any) => {
                        const n = navRef.current
                        if (!n.autoNavigate) return
                        // In fit-to-extent mode let the search-complete handler do the work
                        // (it has the result geometry); just suppress the default jump here.
                        if (n.fitToExtent) return
                        return goToCancellable(v, goToParams.target, n.zoomGoToOpts)
                    }
                }

                let searchWidget: any
                try {
                    await whenSearchComponent()
                    if (cancelled || !searchContainerRef.current) return
                    searchWidget = document.createElement('arcgis-search')
                    // Every option is set before the element is attached, so the
                    // component starts with the full configuration and binds to this
                    // view instead of looking for a parent <arcgis-map>.
                    Object.keys(searchOptions).forEach((option) => { setSearchOption(searchWidget, option, searchOptions[option]) })
                } catch (err) {
                    console.error('[Search Custom] Failed to create the search component:', err)
                    setStatusMsg(__t("searchCouldNotBeCreatedSee"))
                    return
                }

                if (dockOnMap) {
                    // EB 1.22: dock inside <arcgis-map> through its corner slot (no slot =
                    // manual, positioned by CSS). view.ui only when there is no map component.
                    const position = custom.mapPosition || 'top-left'
                    let docked = false
                    if (mapComponent && typeof mapComponent.appendChild === 'function') {
                        try {
                            searchWidget.referenceElement = mapComponent
                            if (position !== 'manual') searchWidget.slot = position
                            mapComponent.appendChild(searchWidget)
                            docked = true
                        } catch (e) { console.error('[Search Custom] Could not dock in the map component; using view.ui:', e) }
                    }
                    if (!docked) {
                        try { view.ui.add(searchWidget, position); searchWidget.__scDockedViaUi = true } catch (e) { console.error('[Search Custom] view.ui.add failed:', e) }
                    }
                } else {
                    setSearchBarClass(searchWidget, custom.barStyle as any, true)
                    searchContainerRef.current.appendChild(searchWidget)
                }

                // Wait for the component to load (bounded), so the active source is
                // set after its sources exist and its shadow root can be styled.
                try {
                    if (typeof searchWidget.componentOnReady === 'function') {
                        await Promise.race([
                            Promise.resolve(searchWidget.componentOnReady()).catch((): void => undefined),
                            new Promise(resolve => setTimeout(resolve, 8000))
                        ])
                    }
                } catch { /* noop */ }
                if (cancelled) {
                    disposeSearchElement(searchWidget, view, dockOnMap)
                    return
                }
                if (!dockOnMap) styleSearchElement(searchWidget)

                // Set the active source AFTER construction. -1 selects "All" (and is what
                // makes the "All" placeholder show); 0..maxIdx selects a specific source;
                // an out-of-range positive index (e.g. from a legacy import) is ignored so
                // it can never blank the box.
                try {
                    if (custom.activeSourceIndex != null) {
                        const maxIdx = sources.length - 1
                        const i = custom.activeSourceIndex as number
                        if (i === -1 || (i >= 0 && i <= maxIdx)) searchWidget.activeSourceIndex = i
                    }
                } catch (e) { console.error('[Search Custom] Could not set active source:', e) }

                // LayerTemplate / None: zoom to the matched result.
                if (popupMode !== CustomPopupMode.SpatialLookup) {
                    searchWidget.addEventListener('arcgisSearchComplete', (evt: any) => {
                        const event = evt?.detail
                        const n = navRef.current
                        if (!n.autoNavigate) return
                        const firstResult = event?.results?.[0]?.results?.[0]
                        const feature = firstResult?.feature
                        const geom: any = feature?.geometry
                        if (!geom) return

                        // Fit-to-extent mode: zoom to the result's full extent (parcels,
                        // districts, streets), with a small margin. Points have no usable
                        // extent, so they fall back to the fixed-scale path below.
                        if (n.fitToExtent) {
                            const ext = geom.extent || firstResult?.extent
                            if (ext && typeof ext.expand === 'function') {
                                goToCancellable(view, ext.expand(1.1), n.zoomGoToOpts)
                                return
                            }
                            if (ext) { goToCancellable(view, ext, n.zoomGoToOpts); return }
                        }

                        // Fixed-scale (default): go to the location at the source's scale.
                        let loc: any = geom
                        if (loc.type !== 'point') {
                            if (loc.centroid) loc = loc.centroid
                            else if (loc.extent?.center) loc = loc.extent.center
                            else return
                        }
                        goToCancellable(view, { target: loc, scale: n.zoomScale }, n.zoomGoToOpts)
                    })
                }

                // Record selected results into recent-search history (any popup mode).
                // Always attached; gated live by the history toggle so flipping it on/off
                // never rebuilds the widget.
                searchWidget.addEventListener('arcgisSelectResult', (evt: any) => {
                    const event = evt?.detail
                    beaconRef.current?.action('search')
                    if (!histCfgRef.current.enabled) return
                    const name = event?.result?.name
                    if (name) pushHistory(name)
                })

                // SpatialLookup: run intersect rules and build a popup.
                if (popupMode === CustomPopupMode.SpatialLookup) {
                    const rules = (custom.lookupRules || []).filter(r => r.enabled !== false)
                    const ruleLayers: Record<string, FeatureLayer> = {}
                    for (const r of rules) {
                        if (!ruleLayers[r.layerUrl]) ruleLayers[r.layerUrl] = new FeatureLayer({ url: r.layerUrl, outFields: ['*'] })
                    }
                    searchWidget.addEventListener('arcgisSelectResult', async (evt: any) => {
                        const event = evt?.detail
                        beaconRef.current?.action('lookup')
                        const resultName = event?.result?.name || __t("searchResults")
                        const feature = event?.result?.feature
                        const location = feature?.geometry
                        if (!location || location.type !== 'point') return
                        // Cancel the previous lookup so a slow one can never open a stale popup.
                        try { lookupAbortRef.current?.abort() } catch { /* noop */ }
                        const ctrl = new AbortController()
                        lookupAbortRef.current = ctrl
                        const signal = ctrl.signal
                        const sections: string[] = []
                        for (const rule of rules) {
                            if (signal.aborted) return
                            const layer = ruleLayers[rule.layerUrl]
                            try {
                                await layer.load({ signal })
                                const q = layer.createQuery()
                                q.geometry = location
                                q.spatialRelationship = (rule.spatialRelationship as any) || 'intersects'
                                q.returnGeometry = false
                                q.outFields = ['*']
                                const res = await layer.queryFeatures(q, { signal })
                                const matched = res.features?.[0]
                                const attrs = matched ? matched.attributes : null
                                const html = buildLookupRuleHtml(rule, resultName, attrs, layer.fields as any, urlRules)
                                if (html) sections.push(html)
                            } catch (err) {
                                // A cancelled lookup is not a failed layer.
                                if (signal.aborted || (err as any)?.name === 'AbortError') return
                                beaconRef.current?.error(err, 'lookup')
                                console.error('[Search Custom] Lookup rule query failed:', rule.layerUrl, err)
                            }
                        }
                        if (signal.aborted || cancelled) return
                        if (lookupAbortRef.current === ctrl) lookupAbortRef.current = null
                        if (!navRef.current.openPopupOnSelect) return
                        const content = `<div class="popup-details" style="padding:10px;">${sections.join('<hr/>')}</div>`
                        const popupArgs = { title: applyTokens(__tc(custom.spatialPopupTitle, "result"), resultName, {}), content, location }
                        try {
                            if (typeof mapComponent?.openPopup === 'function') {
                                // EB 1.21+: <arcgis-map> owns the popup.
                                mapComponent.openPopup(popupArgs)
                            } else if (typeof (view as any)?.popup?.open === 'function') {
                                // EB 1.20 and earlier.
                                ; (view as any).popup.open(popupArgs)
                            } else {
                                console.error('[Search Custom] No popup API available on this map; skipping popup.')
                            }
                        } catch (err) {
                            beaconRef.current?.error(err, 'lookup')
                            console.error('[Search Custom] Could not open the spatial lookup popup:', err)
                        }
                    })
                }

                searchWidgetRef.current = searchWidget

                // Collapse recent-search history on ANY change to the search term - both
                // typing and clearing via the ✕ button - and briefly suppress reopening so
                // a focus bounce from those actions can't pop it back. History only
                // reopens on a genuine focus of the empty box.
                try { termWatchRef.current?.remove?.() } catch { /* noop */ }
                termWatchRef.current = reactiveUtils.watch(
                    () => (searchWidgetRef.current as any)?.searchTerm,
                    () => { setShowHistory(false); suppressUntilRef.current = Date.now() + 500 }
                )

                setStatusMsg('')
            } catch (err) {
                beaconRef.current?.error(err, 'open')
                console.error('[Search Custom] Build failed; showing a message instead of a blank widget.', err)
                setStatusMsg(__t("thisSearchConfigurationCouldNotBe"))
            }
        }

        // Attach synchronously when the view is ready (e.g. rebuild after a settings
        // change) so the search box never disappears between renders.
        if ((view as any).ready === true) {
            attach()
        } else if (typeof (view as any).when === 'function') {
            ; (view as any).when(attach, (e: any) => {
                console.error('[Search Custom] view.when() failed:', e)
                setStatusMsg(__t("theMapViewDidNotFinish"))
            })
        } else {
            attach()
        }

        return () => {
            cancelled = true
            try { lookupAbortRef.current?.abort() } catch { /* noop */ }
            lookupAbortRef.current = null
            try { goToAbortRef.current?.abort() } catch { /* noop */ }
            goToAbortRef.current = null
            try { termWatchRef.current?.remove?.() } catch { /* noop */ }
            termWatchRef.current = null
            if (searchWidgetRef.current) {
                disposeSearchElement(searchWidgetRef.current, view, dockOnMap)
                searchWidgetRef.current = null
            }
            // Put back the map popup settings and web map layer popups this build changed.
            for (let i = restores.length - 1; i >= 0; i--) {
                try { restores[i]() } catch { /* noop */ }
            }
            restores.length = 0
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [jimuMapView, structuralKey, useMapWidgetIds, dsReadyTick])

    // Keep the look class on the element in step with the Bar style setting
    // (it is not part of the rebuild key).
    useEffect(() => {
        const w = searchWidgetRef.current as any
        if (!w || !custom) return
        setSearchBarClass(w, custom.barStyle as any, (custom.placement || 'widget') !== 'map')
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [custom?.barStyle, custom?.placement])

    // Apply simple, live-updatable options without a rebuild.
    useEffect(() => {
        const w = searchWidgetRef.current as any
        if (!w || !custom) return
        if (custom.autoSelect != null) setSearchOption(w, 'autoSelect', custom.autoSelect)
        if (custom.searchAllEnabled != null) setSearchOption(w, 'searchAllEnabled', custom.searchAllEnabled)
        if (custom.resultGraphicEnabled != null) setSearchOption(w, 'resultGraphicEnabled', custom.resultGraphicEnabled)
        if (custom.locationEnabled != null) setSearchOption(w, 'locationEnabled', custom.locationEnabled)
        if (custom.suggestionsEnabled != null) setSearchOption(w, 'suggestionsEnabled', custom.suggestionsEnabled)
        if (custom.minSuggestCharacters != null) w.minSuggestCharacters = custom.minSuggestCharacters
        if (custom.maxResults != null) w.maxResults = custom.maxResults
        if (custom.maxSuggestions != null) w.maxSuggestions = custom.maxSuggestions
        if (custom.popupEnabled != null && custom.popupMode !== CustomPopupMode.SpatialLookup &&
            custom.popupMode !== CustomPopupMode.InheritWebMap) {
            setSearchOption(w, 'popupEnabled', custom.popupEnabled)
        }
        if (custom.autoNavigate != null) setSearchOption(w, 'autoNavigate', custom.autoNavigate)
        // Placeholder and active source are volatile, display-only settings; apply
        // them live so editing them never rebuilds (and blanks) the Search.
        if (custom.allPlaceholder != null) w.allPlaceholder = custom.allPlaceholder
        if (custom.activeSourceIndex != null) {
            try {
                const count = (w.allSources?.length ?? w.sources?.length ?? 0) as number
                const i = custom.activeSourceIndex as number
                if (i === -1 || (i >= 0 && i <= count - 1)) w.activeSourceIndex = i
            } catch { /* noop */ }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        custom?.autoSelect, custom?.searchAllEnabled, custom?.resultGraphicEnabled,
        custom?.locationEnabled, custom?.suggestionsEnabled, custom?.minSuggestCharacters,
        custom?.maxResults, custom?.maxSuggestions, custom?.popupEnabled, custom?.autoNavigate,
        custom?.allPlaceholder, custom?.activeSourceIndex
    ])

    const handleActiveViewChange = (view: JimuMapView): void => {
        setJimuMapView(view)
    }

    return (
        <div className={`widget-search jimu-widget search-styled bar-${custom?.barStyle || 'default'} size-${custom?.barSize || 'comfortable'}`}
            role='search' aria-label={__t("uiMapSearch")}
            style={{ ['--sc-accent' as any]: custom?.barAccent || '#003A55' }}>
            {(props.useDataSources || []).map((uds: any) => (
                <DataSourceComponent key={uds.dataSourceId} useDataSource={uds} widgetId={props.id}
                    onDataSourceCreated={() => setDsReadyTick(t => t + 1)} />
            ))}
            <div className='search-box-wrap'>
                <div className='search-container' ref={searchContainerRef}></div>
                {custom?.searchHistoryEnabled && showHistory && history.length > 0
                    ? <div className='search-history-dropdown' ref={panelRef} role='listbox' aria-label={__t("clearRecentSearches")}>
                        {history.map((t, i) => {
                            const ci = t.indexOf(',')
                            const primary = ci > -1 ? t.slice(0, ci) : t
                            const secondary = ci > -1 ? t.slice(ci + 1).trim() : ''
                            return (
                                <button key={`${t}-${i}`} type='button' role='option' aria-selected='false'
                                    className='shd-item' aria-label={__t("uiSearchAgainFor", { t: t })}
                                    onMouseDown={(e: any) => { e.preventDefault(); selectHistory(t) }}
                                    onKeyDown={(e: any) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectHistory(t) } }}>
                                    <span className='shd-icon' aria-hidden='true'>
                                        <svg viewBox='0 0 24 24' width='18' height='18'>
                                            <circle cx='12' cy='12' r='9' fill='none' stroke='currentColor' strokeWidth='1.6' />
                                            <path d='M12 7v5l3.5 2' fill='none' stroke='currentColor' strokeWidth='1.6' strokeLinecap='round' />
                                        </svg>
                                    </span>
                                    <span className='shd-text'>
                                        <span className='shd-primary'>{primary}</span>
                                        {secondary ? <span className='shd-secondary'>{secondary}</span> : null}
                                    </span>
                                </button>
                            )
                        })}
                        <button type='button' className='shd-clear'
                            aria-label={__t("uiClearRecentSearchHistory")}
                            onMouseDown={(e: any) => { e.preventDefault(); clearHistory(); setShowHistory(false) }}>
                            {__t("uiClearRecentSearches")}
                        </button>
                    </div>
                    : null}
            </div>
            {statusMsg
                ? <div className='search-status' role='status' aria-live='polite'
                    style={{ font: '12px/1.4 sans-serif', color: '#3a3a3a', padding: '4px 6px' }}>{statusMsg}</div>
                : null}
            <JimuMapViewComponent
                useMapWidgetId={useMapWidgetIds?.[0]}
                onActiveViewChange={handleActiveViewChange}
            />
        </div>
    )
}

export default Widget