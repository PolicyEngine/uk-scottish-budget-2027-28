# Colours

One colour template for the dashboard, ported with the Autumn Budget 2026 dashboard's design ([PolicyEngine/uk-autumn-budget-dashboard-2026](https://github.com/PolicyEngine/uk-autumn-budget-dashboard-2026), `docs/COLOURS.md` there). Every colour has a role, and each role has one colour on every tab.

- **CSS** takes the `--c-*`, `--ramp-*` and `--series-*` tokens in the `:root` blocks of [`dashboard/app/globals.css`](../dashboard/app/globals.css) (over `@policyengine/ui-kit/theme.css`).
- **JS and charts** take the mirror in [`dashboard/src/utils/chartTheme.js`](../dashboard/src/utils/chartTheme.js) (`CHART_COLOURS`, `POLICY_RAMPS`, `MAGNITUDE_RAMPS`, `SERIES_COLOURS`), because SVG and PNG downloads need literal values.
- **Measures** take their colour from the measure catalogue ([`dashboard/src/utils/measureCatalogue.jsx`](../dashboard/src/utils/measureCatalogue.jsx)): within each budgetary direction, the measures with figures, ranked by the size of their published figures (largest first), take that direction's ramp in order, largest darkest. A withheld figure counts as nothing in that ranking. A measure in the household calculator alone (status `held`) has no figure: it takes its direction from the example households, in whichever year it moves them (what they gain is a cost), and its colour from that direction's ramp. A measure we do not model is grey. A measure's colour is its identity on every chart, key, card and pill.

## Roles

| Role | CSS token | JS name | Hex |
| --- | --- | --- | --- |
| Gain (better off, a rise in income) | `--c-gain` | `CHART_COLOURS.gain` | `#319795` |
| Gain as text | `--c-gain-text` | `.gainText` | `#0F766E` |
| Loss (worse off, a fall in income) | `--c-loss` | `CHART_COLOURS.loss` | `#D97706` |
| Loss as text | `--c-loss-text` | `.lossText` | `#B45309` |
| No change; before the Budget (dashed); an official figure | `--c-no-change`, `--c-before` | `.noChange`, `.before` | `#9CA3AF` |
| After the Budget (solid) | `--c-after` | `.after` | `#319795` |
| Net line and its dots | `--c-net` | `.net` | `#000000` |
| Zero line / grid / axis / tick label | `--c-zero-line` / `--c-grid` / `--c-axis` / `--c-tick` | `.zeroLine` / `.grid` / `.axis` / `.tick` | `#374151` / `#E5E7EB` / `#D1D5DB` / `#6B7280` |
| Highlight (the selected year, the title band) | `--c-highlight` | `.highlight` | `#285E61` |
| Hover behind a bar or row | `--c-hover` | `.hover` | `#EEF6F6` |
| Measures that raise revenue (largest darkest) | `--ramp-raise-1…6` | `POLICY_RAMPS.raise` | `#78350F #92400E #B45309 #D97706 #F59E0B #FBBF24` |
| Measures that cost revenue (largest darkest) | `--ramp-cost-1…4` | `POLICY_RAMPS.cost` | `#0D9488 #14B8A6 #2DD4BF #5EEAD4` |
| A measure with no figures | — | `MEASURE_RAMPS.neutral` | `#9CA3AF` |
| Lines with no meaning of their own, in order | `--series-1…5` | `SERIES_COLOURS` | `#319795 #026AA2 #0EA5E9 #285E61 #64748B` |
| Notices (the pre-release banner, pending data) | `--c-notice-bg`, `--c-notice-text` | `.noticeBg`, `.noticeText` | `#FFF7E6`, `#7A5A1F` |

The full list, with the chart series only one chart uses, is in the `:root` block of `globals.css` and `CHART_COLOURS`.

This replaces the template's teal-and-grey palette (gains teal, losses grey): losses are now amber, as on the Autumn Budget 2026 dashboard. Whether to keep that is one of the design decisions for review.

## The rule, and how it is enforced

Colour literals (`#hex`, `rgb()`/`hsl()`, and named colours such as `white`) are written in two places only: a `:root` or `@theme` block of `dashboard/app/globals.css`, and `dashboard/src/utils/chartTheme.js`. Everywhere else takes a token. `transparent`, `currentColor`, `inherit`, `none` and masks are always allowed.

`dashboard/src/colourGuard.test.js` (run by `bun run test`) scans every `.js`, `.jsx` and `.css` file under `dashboard/src/` and `dashboard/app/`, and fails with each `file:line`.
