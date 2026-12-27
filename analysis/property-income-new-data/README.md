# Scottish property income rates on the new data, 2027-28

Analysis for [microcosm#1999](https://github.com/PolicyEngine/microcosm/issues/1999), step 4: the dashboard's analysis of the Scottish property income rates, rerun on the national and local-area files Microcosm promoted on 21 December 2026. Microcosm calibrates both to Scottish taxpayers' property income in eight bands of total income ([microcosm#2124](https://github.com/PolicyEngine/microcosm/pull/2124)). It stands apart from the dashboard pipeline: nothing here feeds `src/`, `dashboard/` or the published results, and the dashboard stays on its pinned file and engine.

## The rule

The dashboard's measure `scottish_property_income_rates` taxes property income at 25%, 26%, 27%, 48%, 51% and 54% from 2027-28: 6p above the rate on earnings, self-employment and pensions in each Scottish band, measured against current law. `run.py` runs it through the dashboard's own code (`national.run_measure`), unchanged.

## The data

| File | Build | Scottish property income in calibration |
| - | - | - |
| Published | `uk-frs-calibration-attempt-20261203T195135Z-6608c43f`, national, FRS 2024-25 | Taxpayers with property income and their total ([microcosm#1868](https://github.com/PolicyEngine/microcosm/issues/1868)) |
| New national | `uk-frs-calibration-attempt-20261219T200441Z-ec078bb0`, national, FRS 2024-25 (the same survey households) | The total and eight bands of total income, for taxpayers and for amount: 18 rows |
| New local-area | `uk-local-candidate-f100-s42-20261219T095552Z-512d2059`, FRS 2022-23 to 2024-25, pooled ([microcosm#1838](https://github.com/PolicyEngine/microcosm/pull/1838)) | The same 18 rows |

The 18 rows apply the 2023-24 SPI tape's Scottish shares by band (under £20,000, £20,000 to £30,000, £30,000 to £40,000, £40,000 to £50,000, £50,000 to £70,000, £70,000 to £100,000, £100,000 to £150,000, £150,000 and over) to the Scottish totals the published file already binds. The new national file meets all 18 within 0.8%, the new local-area file within 3.1%.

The change from the published file is every data change between the builds of 3 and 19 December, not the band rows alone. Among them, the SPI records moved to the 2023-24 tape ([microcosm#2018](https://github.com/PolicyEngine/microcosm/pull/2018)), and the local-area file pools three FRS years.

## Files

| File | Contents |
| - | - |
| `run.py` | Runs the dashboard's analysis of the measure on one file and adds two tables |
| `results.json` | Output of `run.py` for the three files |

## Run

From the repository root, in the dashboard's environment (`uv sync --locked --extra model`), with `HUGGING_FACE_TOKEN` set for the gated dataset `policyengine/populace-uk-private`:

```bash
uv run python -I analysis/property-income-new-data/run.py published
uv run python -I analysis/property-income-new-data/run.py national
uv run python -I analysis/property-income-new-data/run.py local
```

Each run downloads its file at the revision in `results.json`, or takes a local copy as a second argument. It stops unless the file has the SHA-256 its release certifies. On a 32 GB Mac each national run takes about 10 minutes and the local-area run about 4.

## Method

- Engine: policyengine 6.22.0, policyengine-uk 2.179.2 and policyengine-core 3.34.10, the dashboard's (`engine.check_engine`). Microcosm built the new files on policyengine-uk 2.180.0, which changes the Universal Credit housing element, Housing Benefit and Local Housing Allowance eligibility and the Universal Credit education rule, and nothing in income tax. policyengine 6.28.6 certifies the two new files as a pair on policyengine-uk 3.0.1; this analysis does not move to it.
- The local-area file runs on its Scottish rows, which the dashboard's `engine.write_scottish_rows` writes, as for the dashboard's council results. The whole file needs more memory than a 32 GB machine has.
- The tables the dashboard publishes for a measure (cost, deciles, age groups, Gini, growth, household scatter and poverty) come from its own code (`pipeline.combine`). It withholds any figure on fewer than 3 survey households (`source_household_id`, copies counted once) and labels the rest `<10`, `10–29` or `30+`. `results.json` also holds the measure's own winners and losers, which the dashboard publishes for its package only.
- Two tables are new, both for 2027-28:
  - `decile_share_of_change`: each decile's share of the fall in Scottish household net income. Deciles are tenths of people ranked by equivalised household net income, as on the dashboard. A share is shown only where the dashboard shows its decile.
  - `owners_by_income`: Scottish taxpayers with property income ("owners") by total income before allowances (Income Tax Act 2007 s.23, Step 1). For each band: owners, their property income and the share of it above tax-free allowances, the owners whose tax rises by more than £1, the extra tax, and the average extra tax of those owners. A band rests on the fewest survey households among its owners, the owners whose tax changes and the owners who pay more. `run.py` withholds a band under 3 with partners, so the row for all owners minus the shown bands never gives one back. It withholds no band on these files.
- On the published file the run gives the dashboard's published figures for the measure. Of the 1,901 values in its cost, deciles, age groups, Gini, growth, scatter and poverty rows, one differs: decile 10's average for 2027-28 is −£135.90 here and −£135.89 on the dashboard (`check_against_published` in `results.json`).
- Static: no behavioural response.

## Results

All figures are for 2027-28 unless a year is given.

### Revenue (£m)

| Year | Published file | New national | New local-area | Scottish Fiscal Commission, static |
| - | -: | -: | -: | -: |
| 2027-28 | 89.8 | 90.4 | 89.2 | 83.0 |
| 2028-29 | 93.1 | 93.7 | 92.7 | 86.7 |
| 2029-30 | 97.2 | 97.4 | 96.5 | 90.6 |
| 2030-31 | 101.4 | 101.3 | 100.4 | 94.5 |
| 2031-32 | 105.0 | 104.9 | 103.9 | 98.2 |

The Commission's figures are its static costing (Scotland's Economic and Fiscal Forecasts, December 2026, Annex A, Figure A.2), as the dashboard gives them. Its costing after behaviour is £76.1m in 2027-28.

### Owners by total income

Share of owners' property income:

| File | Under £12,570 | £12,570 to £30,000 | £30,000 to £50,000 | £50,000 to £100,000 | £100,000 and over | All owners |
| - | -: | -: | -: | -: | -: | -: |
| Published file | 1.7% | 18.2% | 17.2% | 31.5% | 31.4% | £1,711m |
| New national | 7.7% | 16.6% | 23.3% | 29.9% | 22.5% | £1,798m |
| New local-area | 3.0% | 14.6% | 26.7% | 34.0% | 21.6% | £1,678m |

Share of the extra tax:

| File | Under £12,570 | £12,570 to £30,000 | £30,000 to £50,000 | £50,000 to £100,000 | £100,000 and over | All owners |
| - | -: | -: | -: | -: | -: | -: |
| Published file | 0% | 10.0% | 19.7% | 34.7% | 35.6% | £89.8m |
| New national | 0% | 12.0% | 25.9% | 35.2% | 26.8% | £90.4m |
| New local-area | 0% | 10.7% | 27.4% | 37.7% | 24.1% | £89.2m |

Owners, and owners who pay more:

| File | Under £12,570 | £12,570 to £30,000 | £30,000 to £50,000 | £50,000 to £100,000 | £100,000 and over | All owners |
| - | -: | -: | -: | -: | -: | -: |
| Published file | 7,300 (0) | 50,500 (48,500) | 30,600 (30,000) | 42,700 (37,100) | 25,200 (23,700) | 156,200 (139,300) |
| New national | 25,800 (0) | 39,900 (35,700) | 42,000 (38,200) | 47,300 (43,300) | 17,700 (17,700) | 172,600 (134,900) |
| New local-area | 15,800 (0) | 34,400 (31,700) | 44,900 (41,700) | 48,500 (46,600) | 16,100 (15,500) | 159,600 (135,400) |

Average extra tax of an owner who pays more (£ a year):

| File | Under £12,570 | £12,570 to £30,000 | £30,000 to £50,000 | £50,000 to £100,000 | £100,000 and over | All owners |
| - | -: | -: | -: | -: | -: | -: |
| Published file | – | 185 | 588 | 840 | 1,349 | 644 |
| New national | – | 304 | 614 | 737 | 1,372 | 671 |
| New local-area | – | 303 | 587 | 722 | 1,393 | 659 |

Share of owners' property income above tax-free allowances:

| File | Under £12,570 | £12,570 to £30,000 | £30,000 to £50,000 | £50,000 to £100,000 | £100,000 and over | All owners |
| - | -: | -: | -: | -: | -: | -: |
| Published file | 0% | 55% | 100% | 96% | 99% | 89% |
| New national | 0% | 62% | 93% | 99% | 100% | 84% |
| New local-area | 0% | 66% | 93% | 98% | 99% | 89% |

Survey households behind each band:

| File | Under £12,570 | £12,570 to £30,000 | £30,000 to £50,000 | £50,000 to £100,000 | £100,000 and over | All owners |
| - | -: | -: | -: | -: | -: | -: |
| Published file | 10–29 | 10–29 | 10–29 | 30+ | 10–29 | 30+ |
| New national | 10–29 | 10–29 | 10–29 | 10–29 | 30+ | 30+ |
| New local-area | 30+ | 30+ | 30+ | 30+ | 30+ | 30+ |

Owners with total income under £12,570 pay nothing extra: their allowances cover their property income. The new files hold fewer owners with £100,000 or more (17,700 and 16,100, against 25,200), and those owners pay 24% to 27% of the extra tax, against 36%. Owners with £30,000 to £100,000 pay 61% on the new national file and 65% on the new local-area file, against 54%.

### Household deciles

| Decile | Average change (£ a year, % of net income): published file | New national | New local-area | Share of the fall in net income: published file | New national | New local-area |
| -: | -: | -: | -: | -: | -: | -: |
| 1 | −35.86 (−0.19%) | −6.51 (−0.04%) | −23.09 (−0.13%) | 14.1% | 2.6% | 9.2% |
| 2 | −7.63 (−0.02%) | −10.59 (−0.03%) | −12.79 (−0.04%) | 2.5% | 3.5% | 4.4% |
| 3 | −20.44 (−0.05%) | −13.27 (−0.04%) | −10.75 (−0.03%) | 6.2% | 4.3% | 3.5% |
| 4 | −8.40 (−0.02%) | −19.12 (−0.04%) | −19.56 (−0.04%) | 2.3% | 5.4% | 5.7% |
| 5 | −22.53 (−0.05%) | −4.13 (−0.01%) | −18.56 (−0.04%) | 6.2% | 1.1% | 5.0% |
| 6 | −8.71 (−0.02%) | −11.68 (−0.02%) | −29.77 (−0.05%) | 2.4% | 3.0% | 7.7% |
| 7 | −37.73 (−0.06%) | −25.14 (−0.04%) | −34.71 (−0.05%) | 10.2% | 5.8% | 8.7% |
| 8 | −39.07 (−0.05%) | −59.54 (−0.08%) | −45.30 (−0.06%) | 8.9% | 14.0% | 11.1% |
| 9 | −35.86 (−0.05%) | −54.99 (−0.07%) | −52.30 (−0.07%) | 9.0% | 14.0% | 13.0% |
| 10 | −135.90 (−0.11%) | −168.89 (−0.14%) | −121.74 (−0.09%) | 38.2% | 46.3% | 31.7% |

Averages are per household, as on the dashboard. On the new local-area file each decile rests on 30 or more survey households; on the published and new national files four deciles each rest on fewer than 10. Deciles 1 to 5 bear 31% of the fall on the published file, 17% on the new national file and 28% on the new local-area file; decile 10 bears 38%, 46% and 32%.

### Other figures

| | Published file | New national | New local-area |
| - | -: | -: | -: |
| People in Scotland whose household's net income falls by more than £1 | 6.04% | 6.25% | 6.09% |
| Change in the Gini index, before housing costs | −0.00022 | −0.00024 | −0.00011 |
| Owners' property income, against the Commission's £1,664m (December 2026, paragraph A.5) | £1,711m | £1,798m | £1,678m |
| Share of it above tax-free allowances, against the about 83% the Commission's costing implies | 89% | 84% | 89% |

## Limits

- The two new files agree on owners by income but not on household deciles. The new local-area file holds about 400 survey households with property income, from three FRS years, against about 120 in the new national file and about 100 in the published file.
- Deciles rank households by equivalised household net income. The owner tables rank owners by their own total income before allowances, so the two group owners differently.
- The method note gives £1.62 billion of property income in 2027-28 and about 93% of it above allowances. On the published file this script gives £1,711m and 89%. The method note's figures predate the published run, and this analysis does not trace the difference.
- The engine is the dashboard's, not the policyengine-uk 3.0.1 that certifies the new pair.
