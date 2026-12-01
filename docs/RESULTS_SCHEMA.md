# results.json schema

Written to `dashboard/public/data/results.json` by `scottish-budget generate --placeholder` (before the day) or `scottish-budget combine` (on the day). `publication.validate_results` enforces the rules. `combine` also writes `receipt.json` beside it: git SHA and clean-tree flag, installed versions, bundle dataset, dataset SHA-256, the time, the measures scored, the placeholders dropped, the official costings file read (its path relative to the repository and its SHA-256) and the SHA-256 of `results.json`.

## meta

| Field | Type | Meaning |
|---|---|---|
| `status` | string | `pre-release template`, `provisional` (G2) or `published` |
| `placeholder` | bool | True only in the pre-release file |
| `notice` | string | Must contain "placeholder" while `placeholder` is true |
| `policyengine`, `policyengine_uk`, `dataset` | string | Engine and data pair: read at run time on a model file |
| `dataset_sha256` | string or null | Required on a model file |
| `forecast` | `{vintage, source_url}` | The forecast overlay |
| `basis` | object | The declared basis (METHOD.md) |
| `years` | list of `{year, label}` | Policy years, e.g. `{2027, "2027-28"}` |
| `disclosure_floor` | int | Survey households (not Microcosm rows) below which a decile or band cell is withheld (3, from `dashboard/src/lib/disclosureFloors.json`) |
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
| `first_year` | int or null | First fiscal year, when after 2027-28 |
| `placeholder`, `publish` | bool | A placeholder is never published; `published` needs `publish` |
| `in_baseline` | bool | Decided before the statement, so in the baseline of every figure and never a dropdown policy: a `ledger` row, never a placeholder, with no figure and an `origin`. A statement line that restates it is recorded on it, not costed |
| `origin`, `origin_label` | string or null | Where a baseline row was decided, and its label: `scottish_budget_2026_27` ("Scottish Budget 2026-27"), `uk_autumn_budget_2026` ("UK Autumn Budget 2026"), `uk_budget_2025` ("UK Budget 2025") or `existing_policy` ("Existing policy"). Null for the statement's own measures. `validate_results` refuses a baseline row without a known origin and label, or with a figure, and an origin on any other row |
| `calculator` | bool | Shown with the example households |
| `issues` | list of int | Issues in this repository |
| `budgetary_impact` | list of `{year, label, value_bn, survey_households}` or null | £bn; negative is a cost. Null, never 0, when not computed. Below the headline floor a figure's `value_bn` and `survey_households` are null and `withheld` gives the reason |

## Tables

- `decile_impact[]`: `{measure_id, year, decile, avg_change_gbp, pct_change, survey_households}`, by Scottish decile, per measure (they add across measures). `pct_change` is in per cent. `survey_households` is the band (`<10`, `10–29` or `30+`) of the distinct survey households the value rests on: those whose net income changes, or every household in the cell where none does. No exact count is published. Below the floor, or as the partner of a withheld decile (so the measure's cost minus the shown deciles cannot give it back), the values and `survey_households` are null and `withheld` gives the reason.
- `winners_losers[]`, `poverty[]`, `council_tax_bands[]`, `scotland_vs_rest_of_uk[]`: from the package run (`measure_id` `package`), because they do not add across measures. `council_tax_bands[]` cells (`{measure_id, year, band, avg_change_gbp, survey_households}`) are floored as decile cells are. The other three tables' rows carry `survey_households`, the band of the fewest survey households on any side of the row (gain, lose or little change; poor or not before and after, and changing status; paying less, more or the same as in the rest of the UK). Below the headline floor a row's values and band are null and `withheld` gives the reason. Row counts (`n_records`, Microcosm rows) stay in the partials and are not published.
- `official_costings[]`: `{measure_id, year, official_value_bn, source, basis}` once the costings file exists.
- `households[]`: `{id, label, year, baseline_net_income, reform_net_income, change, rest_of_uk_net_income, scotland_minus_rest_of_uk}`, £ a year. All null in the pre-release file.
- `income_tax_curve[]`: `{year, gross, scotland_current_law, scotland_with_measures, rest_of_uk}`, a single adult's income tax at each £1,000 of gross earnings to £150,000 in the Budget year. Empty in the pre-release file.
