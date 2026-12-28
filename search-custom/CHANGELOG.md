# Changelog

Newest first. Every release bumps `manifest.json` and `package.json` together.

## 1.22.3 (2026-12-28)

- Accessibility (WCAG 2.5.3): the accessible name of each generated link now starts with its visible link text, in the form "<link text>: <field>, opens in a new tab". Before, the name held only the field, so it did not match what is on screen. This covers URL rule links (JS and Arcade), the default "Open link" text, and static lines.
- Docs: `ACCESSIBILITY.md` shows the new form. Use descriptive link text in URL rules (for example "Open PDF"), not "Click here".

## 1.22.2 (2026-12-28)

- Accessibility (WCAG 2.1 AA): the widget now loads the shared accessibility patch (`src/shared/a11y-patch.ts` 1.0.0) once per page. It corrects markup in Esri's own parts that fails axe 4.10.2 scans and has no setting: the builder Window (`aria-modal` on `role="document"`, dialog named only "Window"), the Views Navigation and Menu widgets (`role="menu"` around a tab list), nested group layers in the layer list (`treegrid` inside `rowgroup`), unnamed dropdown buttons, and Text widgets that scroll with no keyboard access. It does not run in the builder. Set `window.__cgjA11yPatchOff = true` to switch it off. Re-check after each Experience Builder upgrade.

## 1.22.1 (2026-12-04)

- Esri check (WIDGETHANDOFF Section 22) against Experience Builder 1.22, ArcGIS Maps SDK for JavaScript (`@arcgis/core`) 5.2.0.
- Changed: with Placement set to Map, the search box docks inside the map component (`jimuMapView.mapComponent.appendChild`, `referenceElement` set to it, corner slot from Map position; Manual has no slot). `view.ui.add` is only the fallback when there is no map component.
- Fixed: spatial lookup queries are cancelled (`AbortSignal`) when a new result is selected and when the widget rebuilds or unmounts, so a slow lookup can no longer open a popup for an older result. A cancelled query is not logged as a failed layer.
- Fixed: the widget no longer leaves its popup changes behind. The map's popup settings (docking, collapse, highlight, visible elements and so on) and any web map layer whose popup it turned on or replaced (Inherit and Layer template modes) are saved first and put back when the widget rebuilds or is removed.
- Fixed: map moves after a search carry an `AbortSignal`; a new move or a rebuild/unmount cancels the old one, and a cancelled move is not logged as an error.
- Fixed: popup content is escaped. Field values, aliases, result names and coded-value names are HTML-escaped in spatial lookup popups (author-written messages still allow HTML) and in the generated Arcade field list; link `href` and `aria-label` attributes are escaped, and a link that is not http(s), mailto or tel becomes inert.
- Accessibility: transitions stop under `prefers-reduced-motion: reduce`, in the widget and in the search component's shadow root.
- Language: "Initializing…", the "Search result" fallback name, "Open link" and "{label}, opens in a new tab" now come from `translations/default.ts` (new keys `initializing`, `opensInNewTab`); the Arcade popup places the field label where the translation puts it. Settings: new-source names, the default placeholder and link text, and the XML import errors are translated too.
- Settings: Lookup rule Layer URL and URL rule Base URL use the same URL box as Service URL (http/https only).
- Build: ambient declaration for the `arcgis-map-components` side-effect import added to `src/editor-shims.d.ts` (Visual Studio TS2882); the unused `esri/widgets/Search` declaration removed. `package-lock.json` version brought in line with `manifest.json` and `package.json`.
- Docs: README requirements now name Experience Builder 1.22.

## 1.22.0 (2026-11-23)

- Changed: the search box is now the Maps SDK `arcgis-search` component instead of the `Search` widget class. Reason: Esri deprecated the widgets in the ArcGIS Maps SDK for JavaScript at version 5.0 and plans to remove them as early as Q1 2027, so anything built on them stops working on an Experience Builder release that ships without them. See [Deprecation: Widgets in ArcGIS Maps SDK for JavaScript](https://support.esri.com/en-us/knowledge-base/deprecation-widgets-in-arcgis-maps-sdk-for-javascript-000040437).
- Settings are unchanged. The widget keeps its option names and maps them onto the component (several component properties are inverted, for example `autoSelect` is `autoSelectDisabled`). Result events come from `arcgisSearchComplete` and `arcgisSelectResult`.
- Bar styles (Square, Curve, Linear, Floating, Soft) and the accent focus ring are applied inside the component's shadow root, where `widget.scss` cannot reach.

## 1.21.3 (2026-09-18)

- Security: the beacon's session id now falls back to `crypto.getRandomValues` and then to a clock value instead of `Math.random`, which CodeQL flags as insecure randomness (shared beacon 1.1.1). The id only groups one page load's events; it is never a secret or a credential.
- Build: `tsconfig.json` is `jsx: react-jsx` with `jsxImportSource: @emotion/react`, matching the Experience Builder client. ts-loader reads the widget tsconfig, and the previous classic `jsx: react` setting made the settings panel and runtime fail with "Cannot convert undefined or null to object" after a full rebuild. No functional change.

## 1.21.2 (2026-09-18)

- Added: anonymous usage and error telemetry (shared beacon module; off unless the portal publishes an exb-beacon-sink table; telemetry: false in config disables it).

## 1.21.1 (2026-09-17)

- Packaging: the Visual Studio editor shims are no longer in the release zip. `publish.ps1` strips them from a staging copy (`$ReleaseOnlyExclude`) and refuses to zip if any ambient `declare module` of react, jimu or esri survives. The shims stay in the GitHub repo; clone users delete them before building.

## Earlier releases

See the GitHub releases page and the changelog section of the README, if any.
