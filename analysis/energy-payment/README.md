# The £100 energy payment in Scotland, 2026-27

Analysis behind the PolicyEngine post on Scotland's £100 council tax credit for energy costs ([policyengine-app-v2#1656](https://github.com/PolicyEngine/policyengine-app-v2/pull/1656)). It stands apart from the dashboard pipeline: nothing here feeds `src/`, `public/` or the published results.

## The rule

The [Scottish Budget 2027-28](https://www.gov.scot/publications/scottish-budget-2027-to-2028/pages/1/) pays a one-off £100 to every household in council tax bands A to D, and to every household in bands E to H that receives Council Tax Reduction (CTR). England's Household Energy Payment stops at band D.

PolicyEngine UK models the UK payment for England only (`household_energy_payment`). Both scripts therefore apply Scotland's rule to model outputs: £100 if `council_tax_band` is A to D, or E to H with `council_tax_reduction > 0`.

## Files

| File | Contents |
| - | - |
| `run.py` | Population estimate for Scotland: recipients, cost, income deciles |
| `results.json` | Output of `run.py` |
| `households.py` | Three example households, each with an English twin |
| `households.json` | Output of `households.py` |

## Run

From the repository root, with `HUGGING_FACE_TOKEN` set for the certified dataset:

```bash
uv run --no-project --with "policyengine[uk]==6.20.3" python -I analysis/energy-payment/run.py
uv run --no-project --with "policyengine[uk]==6.20.3" python -I analysis/energy-payment/households.py
```

## Method

- `pe.uk.managed_microsimulation()` on policyengine 6.20.3, policyengine-uk 2.179.2, certified dataset `microcosm_uk_2024_25` (build `uk-frs-calibration-attempt-20261122T100732Z-b891aa69`, SHA-256 `ae116bc3…165a`). `run.py` stops unless the file it loaded has the SHA-256 the release certifies, and records both in `results.json`.
- Period 2026 (2026-27): the First Minister expects payment in early 2027.
- Households with `country == "SCOTLAND"`: 7,198 records, weighted with `household_weight`. The dataset holds each survey household as several weighted records, so the 7,198 records come from 1,684 distinct survey households (`source_household_id`). Every sample size below counts distinct survey households.
- Static: no behavioural response, and no change in CTR take-up.
- Deciles are tenths of weighted households in Scotland ranked by `equiv_household_net_income`. The share of income uses `household_net_income`.
- No population figure is published on fewer than 30 distinct survey households.

## Results

| | PolicyEngine estimate | Survey households | Published |
| - | -: | -: | -: |
| Households in Scotland | 2.58 million | 1,684 | |
| Households receiving £100 | 1.86 million (72%) | 1,382 | more than 1.9 million (Scottish Budget) |
| Cost at £100 each | £186 million | | £190 million (1.9 million × £100) |
| Bands A to D | not published (see below) | 1,371 | |
| Bands E to H on CTR | not published (under 30) | 21 | about 23,400 (458,950 × 5.1%, [CTR statistics, March 2026](https://www.gov.scot/publications/council-tax-reduction-scotland-2025-2026/pages/7/)) |
| Households with a CTR award | about 150,000 | 176 | 458,950 (March 2026) |

The model gives a CTR award to about a third of the administrative caseload, and only 21 survey households in bands E to H have one. That is below the floor of 30, so `results.json` holds no weighted estimate of the extension. It holds no weighted count of bands A to D or of bands E to H either, because recipients less bands A to D would give the extension back. The post sizes the extension from the Scottish Government's statistics.

### The extension by band

The sample does not support a split of the extension by band. Of the 21 survey households in bands E to H with a CTR award, 14 are in band E, 6 in band F, 1 in band G and none in band H. Each is below 30, so `results.json` records the counts and no weighted figure.

The same limit rules out a split of the extension by income decile: the largest decile cell holds 10 survey households.

### Income deciles (the whole rule)

| Decile | Average gain (£) | Share receiving | Gain (% of net income) | Survey households |
| -: | -: | -: | -: | -: |
| 1 | 88 | 88% | 0.53 | 386 |
| 2 | 83 | 83% | 0.30 | 346 |
| 3 | 81 | 81% | 0.24 | 366 |
| 4 | 81 | 81% | 0.20 | 396 |
| 5 | 73 | 73% | 0.15 | 352 |
| 6 | 78 | 78% | 0.16 | 357 |
| 7 | 75 | 75% | 0.13 | 345 |
| 8 | 59 | 59% | 0.08 | 278 |
| 9 | 58 | 58% | 0.07 | 303 |
| 10 | 44 | 44% | 0.04 | 310 |

### England check

On the same run the model's own `household_energy_payment` reaches 19.66 million households in England, £1.97 billion.

### Example households

| Household | Band | Bill (£) | CTR (£) | England's rule | Scotland's rule |
| - | - | -: | -: | -: | -: |
| Single renter, 30, £28,000, rent £650 a month | C | 1,102.29 | 0 | £100 | £100 |
| Single pensioner, 72, full new State Pension (£12,547.60) and £2,000 private pension | F | 2,015.13 | 1,843.16 | £0 | £100 |
| Couple, 45, £45,000 and £30,000 | F | 2,686.84 | 0 | £0 | £0 |

Bills are Scotland's average band D charge for 2026-27 (£1,653.44) times the band's statutory ratio, less 25% for one adult. Claim flags for CTR, Pension Credit and Universal Credit are set true. An English twin of each household (North West) gives a modelled `household_energy_payment` of £100, £0 and £0.

## Limits

- Scotland also has a separate bands E to H relief with its own income rules. PolicyEngine UK does not model it, and the announcement does not say whether households receiving only that relief qualify.
- Neither the Budget nor the Deputy First Minister's letter gives a qualifying date.
