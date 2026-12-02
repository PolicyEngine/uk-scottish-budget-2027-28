# results.json schema

Written to `dashboard/public/data/results.json` by `scottish-budget generate --placeholder` (before the day) or `scottish-budget combine` (on the day). `publication.validate_results` enforces the rules, among them that every number is finite: a NaN or an infinity is refused, and `write` refuses one too. `combine` also writes `receipt.json` beside it: git SHA and clean-tree flag, installed versions, bundle dataset, dataset SHA-256, the time, the measures scored, the measures not yet run (`not_yet_run`, a partial G2), the runs that move nobody's income by more than £1 (`changes_nobody`), the placeholders dropped, the council runs (`council_runs`: the measures with council cells, those without, which are all of the scored measures or none, and the local-area file and its SHA-256), the official costings file read (its path relative to the repository and its SHA-256) and the SHA-256 of `results.json`.

## meta

| Field | Type | Meaning |
|---|---|---|
| `status` | string | `pre-release template`, `provisional` (G2) or `published` |
| `placeholder` | bool | True only in the pre-release file |
| `notice` | string | Must contain "placeholder" while `placeholder` is true |
| `policyengine`, `policyengine_uk`, `dataset` | string | Engine and data pair: read at run time on a model file |
| `dataset_sha256` | string or null | Required on a model file |
| `local_area_dataset`, `local_area_dataset_sha256` | string or null | The local-area file the council cells come from (`data_build.LOCAL_AREA`); null when the file has no council cells (the pre-release file names the pinned build, with no SHA-256) |
| `forecast` | `{vintage, source_url}` | The forecast overlay |
| `basis` | object | The declared basis (METHOD.md) |
| `years` | list of `{year, label}` | The five policy years, 2027-28 to 2031-32, e.g. `{2027, "2027-28"}`. Each measure's cost and every table below has all five, except `households[]` and `income_tax_curve[]`, which are for the Budget year |
| `disclosure_floor` | int | Survey households (not Microcosm rows) below which a decile, band or council cell is withheld (3, from `dashboard/src/lib/disclosureFloors.json`) |
| `headline_floor` | int | Survey households below which a Scotland-wide figure is withheld (3, from the same file): each measure's cost, and the winners and losers, poverty and rest-of-UK rows |

## measures[]

| Field | Type | Meaning |
|---|---|---|
| `id`, `name`, `description` | string | From the registry; public text |
| `route`, `route_label` | string | Route slug and its plain label |
| `cause`, `topic`, `likelihood` | string | Ledger fields |
| `status` | string | `placeholder`, `provisional`, `published`, `not-computable`, `ledger`, `pending` |
| `reason` | string or null | Required when `status` is `not-computable` |
| `basis_note` | string or null | Public note; null when it would repeat `reason` |
| `caveats` | list of strings | The data limits that leave the measure computable (`data_limits.py`, `blocks=False`); the Method tab states each one, with the measures it applies to |
| `first_year` | int or null | First fiscal year, when after 2027-28 |
| `placeholder`, `publish` | bool | A placeholder is never published; `published` needs `publish` |
| `in_baseline` | bool | Decided before the statement, so in the baseline of every figure and never a dropdown policy: a `ledger` row, never a placeholder, with no figure and an `origin`. A statement line that restates it is recorded on it, not costed |
| `origin`, `origin_label` | string or null | Where a baseline row was decided, and its label: `scottish_budget_2026_27` ("Scottish Budget 2026-27"), `uk_autumn_budget_2026` ("UK Autumn Budget 2026"), `uk_budget_2025` ("UK Budget 2025") or `existing_policy` ("Existing policy"). Null for the statement's own measures. `validate_results` refuses a baseline row without a known origin and label, or with a figure, and an origin on any other row |
| `calculator` | bool | Shown with the example households |
| `issues` | list of int | Issues in this repository |
| `budgetary_impact` | list of `{year, label, value_bn, survey_households}` or null | £bn to four decimal places (the nearest £0.1m); negative is a cost. Null, never 0, when not computed. Below the headline floor a figure's `value_bn` and `survey_households` are null and `withheld` gives the reason |
| `what_changes` | `{display, rows}` or null | What the measure changes, for the policy card: `rows[]` of `{label, unit, primary, points, source}`, each point `{key, label, year, before, after}` with the value under current law (`before`) and with the measure (`after`) in a policy year. `display` says how the page draws the main row (`path`, `before-after` or `switch`). Values come from the registry and from current law on the forecast (`policy_table.what_changes`), never from the survey. Null in a file made without the engine, and for a ledger row, a baseline row, a not-computable line and a measure that changes nothing in the policy years |

## Tables

- `decile_impact[]`: `{measure_id, year, decile, avg_change_gbp, pct_change, survey_households}`, by Scottish decile, per measure (they add across measures). `pct_change` is in per cent. `survey_households` is the band (`<10`, `10–29` or `30+`) of the distinct survey households the value rests on: those whose net income changes, or every household in the cell where none does. No exact count is published. Below the floor, or as the partner of a withheld decile (so the measure's cost minus the shown deciles cannot give it back), the values and `survey_households` are null and `withheld` gives the reason.
- `winners_losers[]`, `poverty[]`, `council_tax_bands[]`, `scotland_vs_rest_of_uk[]`: from the package run (`measure_id` `package`), because they do not add across measures. `council_tax_bands[]` cells (`{measure_id, year, band, avg_change_gbp, survey_households}`) are floored as decile cells are. The other three tables' rows carry `survey_households`, the band of the fewest survey households on any side of the row (gain, lose or little change; poor or not before and after, and changing status; paying less, more or the same as in the rest of the UK). Below the headline floor a row's values and band are null and `withheld` gives the reason. Row counts (`n_records`, Microcosm rows) stay in the partials and are not published. A `poverty[]` row is `{measure_id, year, group, basis, baseline_rate, reform_rate, change_count, survey_households}`: `group` is `all` (all people in Scotland), `children`, `working_age` or `pensioners` (HBAI's three groups, `hbai_person_type`, which add up to all people); the rates are fractions of the group in relative poverty; `change_count` is people of that group. The page shows neither `poverty[]` nor `council_tax_bands[]`: the Poverty sub-tab (too many withheld figures) and the council tax band chart were dropped (María Juaristi, 2 December 2026). The tables stay in the file.
- `council_impact[]`: `{measure_id, year, council_code, council_name, avg_change_gbp, pct_change, survey_households}`, the average change in household net income in each of Scotland's 32 councils (£ a year, and per cent of the council's baseline net income), per scored measure, from the Scottish rows of the local-area file (`docs/METHOD.md`, Geography). There are no rows for the package: beside the measures' rows, its row for a council less the other measures' would give back a withheld cell, so a page adds up the measures' own cells and withholds the sum when a part is withheld. `council_code` and `council_name` are the ONS codes and names in `dashboard/src/lib/scottishCouncils.json`, the only area codes a public file may carry. The table is empty, or every measure with figures (`budgetary_impact`) has one row for each of the 32 councils in each policy year, and no other year; a measure without figures has none. A row holds these fields and no other, and is shown in full (both values and a band) or withheld (both values and the band null, with a reason). No other table holds council rows. With council rows, `meta.local_area_dataset` is set, and on a model file so is its SHA-256. Cells are floored as decile cells are: `survey_households` is the band of the distinct survey households whose net income changes (or of every household in the council where none does). Below the floor, or as the partner of a withheld council (so Scotland's change minus the shown councils cannot give it back), the values and `survey_households` are null and `withheld` gives the reason.
- `official_costings[]`: `{measure_id, year, official_value_bn, official_post_behavioural_bn, source, basis}` once the costings file exists. `official_value_bn` is the figure compared with ours: the Commission's static costing where it publishes one (tax measures), else its single figure (social security). `official_post_behavioural_bn` is its figure after behaviour, the one in its headline tables, shown beside the comparison and never differenced; null where there is none.
- `households[]`: `{id, label, year, baseline_net_income, reform_net_income, change, rest_of_uk_net_income, scotland_minus_rest_of_uk}`, £ a year, net of council tax (each example's 2026-27 bill from Scotland's average Band D and its band, grown to the year; docs/METHOD.md). All null in the pre-release file.
  Each row also holds the detail its card shows (`household_examples.example_detail`), all null in the pre-release file:
  - `measures`: the measures applied, `{id, name, placeholder}`;
  - `programmes`: each tax and benefit, `{id, label, kind, baseline, reform, change}`, £ a year;
  - `by_measure`: each measure's own change in net income, in force alone, `{id, name, change}`, and `interaction`: the change less their sum;
  - `council_tax`: the 2026-27 bill the result started from, as the household calculator's service gives it, with the example's `band`; null for an example without a bill;
  - `earnings_curve`: `{gross, baseline, reform}`, net income under current law and with the measures as the first adult's employment income runs over a grid.
  These are a model household's figures, never a survey record's. They are kept between runs in `data_outputs/household_examples.json` (git-ignored) under a digest of the example, the measures, the engine and the code, so an unchanged example is not run again.
- `income_tax_curve[]`: `{year, gross, scotland_current_law, scotland_with_measures, rest_of_uk}`, a single adult's income tax at each £1,000 of gross earnings to £150,000 in the Budget year. Empty in the pre-release file.

## The Commission's economy forecasts

Forecast changes reads a second file, `dashboard/public/data/sfc_forecasts.json`, written by `scripts/sfc_forecasts.py` from the Scottish Fiscal Commission's Economy figures workbook: `{source, licence, table, sheet, years, series: [{key, label, measure}], forecasts: [{label, outturn_year, url, figures: {key: [per cent or null, one per year]}}], pending}`. Figures are the Commission's as published (growth in per cent, the unemployment rate as a level), by financial year; `pending` names the forecast still to come and goes once it is in. Nothing in it is modelled or survey-based, and nothing in `results.json` depends on it.

## The current-law outlook

Living standards and Poverty on the Pre-measures forecast tab read a third file, `dashboard/public/data/outlook.json`, written by `scottish-budget outlook` (`make outlook`) and made once on the final baseline, before the day while the runs stay on the OBR forecast, or on 3 December after the Commission publishes if they move to its forecast (`docs/OUTLOOK.md`). `docs/OUTLOOK.md` lands with that code. The page fetches it when it opens and keeps its placeholders while it is missing. What the page reads:

- `meta`: `years` (`{year, label}`), `price_base`, `forecast` (`{vintage, source_url}`), `floors`, `label`; `status` and `placeholder` for the release check.
- Ten tables, each cell with its keys, `value` and `survey_households` (a band):
  - `median_income` (`year`, `basis`: £ a year in `price_base` prices), for Scotland, and `median_income_uk`, the same for the UK;
  - `income_growth_by_decile` (`year`, `basis`, `decile`: a fraction, 0.012 is 1.2%) and `income_growth_by_quintile` (the same by fifth, `quintile`);
  - `inequality` (`year`, `basis`, `measure` `gini`), for Scotland, and `inequality_uk`, the same for the UK;
  - `poverty` and `people_in_poverty` (`year`, `measure` `absolute_bhc`, `absolute_ahc`, `relative_bhc` or `relative_ahc`, `group` `all`, `children`, `working_age` or `pensioners`: a share as a fraction, and people in thousands);
  - `poverty_by_group` (`year`, `measure`, `split`, `group`: a share), for the splits that `meta.poverty_splits` lists (`{id, label, of, groups: [{id, label}]}`; `of` is the group of `poverty` that the split divides, `all` or `children`). A split is in the file only when every one of its groups rests on 30 or more survey households in every year (`meta.floors.split_floor`);
  - `poverty_depth` (`year`, `measure` as `poverty`, `line` 40, 50 or 60: the share of people below that percentage of the measure's median).
- A withheld cell has `value: null`, `survey_households: null` and a `withheld` reason. The page never draws or quotes a cell with a `withheld` reason, and both public-data guards refuse one that still carries a value.
- A released build accepts only a real run's `outlook.json`: `meta.status` "pre-measures outlook" and `meta.placeholder` false (the writer marks anything else, a synthetic or test file included). It also refuses one whose `meta.forecast.vintage` is missing or differs from `results.json`'s.

## Tables added on 2 December 2026

Each measure's run, and the package run, also write the tables below (`national.distribution_tables`). An empty list means the model has not run yet, and the page says so. A withheld row keeps its keys with its value and band null and a `withheld` reason, as everywhere else.

| Table | Rows | Fields | What the value is | Floor |
|---|---|---|---|---|
| `age_impact` | each scored measure (no package rows) | `measure_id, year, age_band, avg_change_gbp, survey_households` | The mean change in the net income of the household each person lives in, £ a year, over the people in the age band (`0-15`, `16-24`, `25-34`, `35-49`, `50-64`, `65+`) and over everyone (`all`). A selection adds the measures' cells | 3 survey households whose income changes; a band under it takes a partner, as the bands and their populations give the row for everyone back |
| `gini_change` | each scored measure, and `package` | `measure_id, year, basis, value, survey_households` | The Gini coefficient with the measure less the Gini under current law, people in Scotland, equivalised HBAI income before (`bhc`) or after (`ahc`) housing costs | 3 |
| `growth_effect` | each scored measure, and `package` | `measure_id, year, basis, value, survey_households`, and `decile` (1 to 10) or `quintile` (1 to 5): a row is a tenth or a fifth of people, never both | The change the measure makes to the group's real income growth on the year before, as a fraction. With the outlook's growth under current law `g` (`income_growth_by_decile`, `income_growth_by_quintile`), growth with the measure is `(1 + g) * (1 + value) - 1`. A group's median is the quantile at its middle; the value is the ratio of the two sides' medians this year over the same ratio the year before, less one. A fifth is two tenths; Scotland's sample makes a tenth noisy, so the page shows fifths first | 3 households of the group whose income changes. Where none changes, a 0 rests on everyone in the group; a figure that is not 0 rests on the group's households that changed the year before, and is withheld where they are too few |
| `household_scatter` | each scored measure, and `package` | `measure_id, year, income_band, change_band, change_band_upper, households, survey_households` | Weighted households, to the nearest 100, in a band of net income under current law (£10,000 wide, the last from £100,000 open) and a band of change in net income (`meta.scatter_bins.change_edges`; `null` is an open end; −£1 to £1 is no change) | A cell under 3 survey households is left out of the table, never written as a withheld row |
| `income_distribution` | the package run, both sides (no `measure_id`) | `year, side, percentile, value, survey_households` | Equivalised household net income (modified OECD scale) among people in Scotland, at each percentile from 1 to 99: under current law (`side` `baseline`) and with every measure (`reform`), each ranked on its own side. Net income as the household calculator counts it: no public spending in kind, no business rates or stamp duty. A percentile's value is the person-weighted mean of the households in the band one percentile wide around it, to the nearest £10. The household calculator places a household on the two curves | 10 survey households in the band, or it is left out; a `reform` band where one or two survey households' incomes change is left out, as its gap to the `baseline` band would be theirs |
| `poverty` | `package` as before, and now each scored measure | as before; `change_count` is null on a measure's row | The measure's own change in poverty, for each group | 3 on every side. Within a run, the three groups add up to all people: where one group's row is withheld and the run's row for all people is shown, `pipeline.poverty_table` withholds the other two groups with it. Rows of different runs are not set against each other: each stands on its own floor (María Juaristi's ruling, 2 December 2026) |

The Gini, growth by decile and the scatter do not add up across measures: the page shows one measure's rows, or the package's for all of them.

