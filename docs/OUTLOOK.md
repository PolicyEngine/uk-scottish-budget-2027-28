# The pre-measures outlook

The Outlook tab's Living standards and Poverty sub-tabs show current law in Scotland from 2024-25 to 2031-32, before any measure in the Scottish Budget 2027-28. Current law here is the baseline:
- policyengine-uk's current law, on the forecast overlay;
- the decisions made before the 3 December 2026 statement, which the overlay adds (`src/scottish_budget/forecast/`).

None of it depends on the Budget's measures. It is computed once, kept as a file, and never re-run with the measures. Code: `src/scottish_budget/outlook.py`, ported from the Autumn Budget 2026 dashboard's living-standards outlook (`uk_budget_data.living_standards`).

## Running it

| Command | What it does | Engine |
|---|---|---|
| `make outlook` | One current-law simulation on the certified bundle, read year by year for Scotland (stage 1), saved to `data_outputs/outlook/projections.json`; then the public file (stage 2) | Heavy: the lock, about 4 minutes (on 2 December 2026, on a 32 GB Mac: 4 minutes and 19 GB at peak reading seven years to 2030-31; 4 minutes 10 seconds and 17.5 GB reading eight, to 2031-32, `docs/RUNBOOK.md`) |
| `make outlook-file` | The public file from the saved projections only | None, seconds |

- `data_outputs/` is git-ignored. The projections hold exact figures and exact survey-household counts and are never committed.
- The public file, `dashboard/public/data/outlook.json`, is committed. It holds only floored figures and bands.
- Both files record what they depend on:
  - the engine pair (`DATA_BUILD`);
  - the dataset and its SHA-256;
  - the forecast fingerprint (`fingerprint.forecast_fingerprint()`, which covers the overlay and the baseline layer it carries);
  - digests of the code that made them, including the engine and forecast helpers the run imports inside functions (`_run_helpers`; a test checks the list).
- `build_outlook` refuses projections from another engine, dataset, forecast or run code. `tests/test_outlook.py::test_the_committed_outlook_is_current` fails when the committed file is stale, or on another forecast than `results.json`'s.

**When to run it again:**
- `make outlook` after a bundle change, any change to the forecast overlay or the baseline layer (including a switch of forecast), or a change to the run code.
- `make outlook-file` alone after a change to the floors or to the second stage.
- Never after a change to the Budget's measures, costings or example households.

**Order.** Run it once the baseline work has landed, so the file is made on the final baseline and its fingerprints stay current:
- the earlier decisions in the overlay (#40), which change the baseline and the forecast fingerprint;
- the rewrite of the code fingerprints (#36), which changes this file's code digests but not its figures;
- Scottish council tax growth at outturn (#38) and the child poverty table's switch to relative poverty (#39) have landed.

The run is made on the OBR's October 2026 forecast, which the runs keep for the Budget (below).

## The forecast: OBR for the Budget, the Scottish Fiscal Commission after it

The overlay is `forecast/obr_october_2026.json` (`FORECAST_FILE` in `scottish_budget/forecast/__init__.py`).

**For the Budget the runs stay on the OBR's October 2026 forecast** (Vahid's review and María's ruling, 1 December 2026). The Commission publishes on the day, so switching then would mean re-running the outlook and every measure inside the release window. The outlook is run once, before the day. The Commission's published headline forecasts go on the Forecast changes tab, its December 2026 forecast beside its January 2026 one (`dashboard/public/data/sfc_forecasts.json`, filled on the day by `scripts/sfc_forecasts.py`). They are published figures, not runs, so they never touch this file.

**Moving to the Commission's forecast**, in an update after the Budget:
1. Check the Commission's December 2026 tables for every series the overlay reads. The skeleton, `forecast/sfc_december_2026.json`, is the OBR file with average earnings and CPI emptied (`TO_FILL` in `scripts/make_sfc_skeleton.py`). If the Commission also publishes another series the overlay uses, such as Scottish earnings growth or one that feeds council tax or rents, add it to `TO_FILL` and run the script again.
2. Replace the null values with its calendar-year growth rates, and fill `source_url` and `files`.
3. Switch `FORECAST_FILE` to it. `tests/test_forecast_files.py` refuses a file with an empty value.
4. Run `make outlook` (about 4 minutes) and every measure again on the same forecast, then commit the new `outlook.json` with the new `results.json`. A released page refuses an outlook whose forecast vintage differs from `results.json`'s.

`scripts/make_sfc_skeleton.py` rewrites the skeleton from the OBR file. Run it whenever the OBR file changes before the skeleton is filled; a test fails until the two agree.

## What it computes

People in Scotland, each household counted once per member, as HBAI does. Incomes are equivalised household net income before and after housing costs (`equiv_hbai_household_net_income`, `..._ahc`).

| Table in `outlook.json` | Cell fields | What `value` is | Floor |
|---|---|---|---|
| `median_income` | `year`, `basis` (`bhc`, `ahc`) | Median income, £ a year in 2027-28 prices (deflated by the forecast's CPI, or CPI after housing costs) | 3 survey households |
| `median_income_uk` | as `median_income` | The same for everyone in the UK, for comparison | 3 survey households |
| `income_growth_by_decile` | `year`, `basis`, `decile` (1–10) | Real change in each decile's mean income on the year before (Scottish deciles, re-ranked each year; 0.012 = 1.2%). The mean, not the median: the median is one point of the distribution, and in Scotland's small sample it moves with the few survey households near it | 3 in the decile, both years |
| `income_growth_by_quintile` | `year`, `basis`, `quintile` (1–5) | The same for each fifth (two deciles). A tenth of Scotland's sample is small, so the page shows fifths first | 3 in the fifth, both years |
| `inequality` | `year`, `basis`, `measure` (`gini`) | Gini coefficient | 3 |
| `inequality_uk` | as `inequality` | The same for everyone in the UK | 3 |
| `poverty` | `year`, `measure` (`absolute_bhc`, `absolute_ahc`, `relative_bhc`, `relative_ahc`), `group` (`all`, `children`, `working_age`, `pensioners`) | Share of people in poverty. Absolute: below 60% of the 2024-25 UK median, held constant in real terms (`in_poverty_*`). Relative: below 60% of the year's UK median (`in_relative_poverty_*`, as the Scottish Government measures it). Groups are `hbai_person_type` | 3 in and 3 out of poverty |
| `people_in_poverty` | as `poverty` | People in poverty, thousands | as `poverty` |
| `poverty_by_group` | `year`, `measure`, `split`, `group` | The group's poverty rate. Splits, with the Autumn Budget dashboard's definitions: `tenure` (outright owners, mortgage holders, social renters, private renters) and `family_type` (lone-parent families, couples with children, single adults and couples without children, pensioner families; by benefit unit) divide all people; `children_by_parents` (lone parent, couple) and `children_by_number` (one, two, three or more children in the family) divide children. `meta.poverty_splits` lists the splits in the file, with labels | 3 in and 3 out of poverty, and 30 in every group of the split in every year |
| `poverty_depth` | `year`, `measure` (the four of `poverty`), `line` (40, 50, 60) | Share of people below that percentage of the median the measure is drawn from (the year's UK median, or 2024-25's in real terms) | 3 in every slice between the lines |

Every cell has `value` and `survey_households`, a band (`10–29` or `30+`, or `<10` where the floor allows it). Never an exact count. A withheld cell has `value: null`, `survey_households: null` and a `withheld` reason. The public-data guards read these keys, so the file is checked like `results.json`.

**Disclosure** (counts are distinct survey households, not Microcosm rows):
- **Rates:** a rate needs 3 survey households on each side.
- **Change from the year before:** differences between a figure's years are not a disclosure concern (María's ruling, 1 December 2026), so no figure is withheld for its change from the year before. Each year's rate still needs the floor on both sides. (Until 2 December 2026 a precaution withheld a rate whose change rested on one or two survey households. On the first data run it withheld a large share of the poverty rates, whole years among them, so it was dropped.)
- **Depth:** the three depth shares are nested, so each slice between them must clear the floor.
- **Group totals:** when one group's rate is withheld, the other groups in that year and measure go with it, so the total cannot give it back. The same holds within each split of `poverty_by_group`.
- **Small groups:** a split of poverty is published only when every one of its groups rests on 30 or more survey households in every year (`meta.floors.split_floor`; María Juaristi, 2 December 2026). A smaller group's rate moves by points when one or two households cross the line. So a split is whole or absent; the counts are never in the file.

`meta` gives:
- `status` and `placeholder`. A real run's file has `status` "pre-measures outlook" and `placeholder: false`. A released page accepts nothing else (`dashboard/scripts/check-public-files.mjs`, from #32), and `tests/test_outlook.py` pins both values. A file not made from a run on the certified data (a test's synthetic projections, or any projections without the run's dataset SHA-256) is `placeholder: true`, with "synthetic" in `status` and `notice`. The release check also refuses a file whose forecast vintage is missing or differs from `results.json`'s;
- the years (`{year, label}`), the price base and the deflators;
- the poverty lines;
- the forecast (`vintage`, `source_url`, `fingerprint`);
- the engine, dataset and label;
- the fingerprints and floors;
- the time the projections were run and the time the file was written.

## The page

The six placeholder cards in `dashboard/src/views/OutlookView.jsx` read these tables, on #32's branch:
- **Growth across the distribution:** `income_growth_by_quintile` (fifths, shown first) and `income_growth_by_decile`.
- **Incomes over time:** `median_income` and `median_income_uk`.
- **Inequality over time:** `inequality` and `inequality_uk`.
- **Poverty over time:** `poverty`, each group.
- **Depth of poverty:** `poverty_depth`.
- **Change in poverty by group:** `poverty` by group, and each split of `poverty_by_group` that `meta.poverty_splits` lists.

The three poverty cards share one choice of measure and open on absolute poverty before housing costs, as the Autumn Budget dashboard's do (María Juaristi, 2 December 2026).

The tab says the figures are current law before the Budget, on the forecast named in `meta.forecast`. Official outturn lines (the Scottish Government's *Poverty and Income Inequality in Scotland*) are a later addition.
