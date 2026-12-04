# Scottish Child Payment of £40 a week for children under one

Analysis for the PolicyEngine post on the Scottish Child Payment in the Scottish Budget 2027-28 ([policyengine-app-v2 #1652](https://github.com/PolicyEngine/policyengine-app-v2/pull/1652)). It reads no dashboard results (`public/`, `results.json`); it runs its own simulations and writes `results.json` in this folder.

## The measure

The Scottish Budget 2027-28 raises the Scottish Child Payment to £40 a week for children under one from October 2027, at a cost of £3.5 million in 2027-28, for an estimated 12,000 children ([chapter 1](https://www.gov.scot/publications/scottish-budget-2027-to-2028/pages/1/), [chapter 6](https://www.gov.scot/publications/scottish-budget-2027-to-2028/pages/6/)). The standard rate in 2027-28 is £29.20 a week ([Scottish Fiscal Commission, December 2026](https://fiscalcommission.scot/publications/scotlands-economic-and-fiscal-forecasts-december-2026/), Figure S5.3), so a child under one is paid £10.80 a week more from October.

## Method

Engine: policyengine 6.22.0, policyengine-uk 2.179.2, Microcosm UK build 6608c43f (`uk-frs-calibration-attempt-20261203T195135Z-6608c43f`), through `scottish_budget.engine.build_microsimulation` (`pe.uk.managed_microsimulation`) on the repository's forecast overlay (OBR, October 2026). Static: nobody changes their work or claims.

Each script sets the three parameters itself, so it does not depend on the overlay's own treatment of the premium (`UNDER_ONE_SHARE_OF_2027`): the standard rate (£29.20), the contributed reform's switch (`in_effect`) and the total for a child under one (`under_one`).

| Run | Child under one, £ a week | What it stands for |
| - | -: | - |
| `standard` | 29.20 | No higher rate |
| `budget_2027_28` (households only) | 34.60 | £29.20 for 26 weeks, £40 for 26: the Budget's measure in 2027-28 |
| `full_year` | 40.00 | £40 for 52 weeks |

The engine pays a yearly amount, a weekly rate times 52, to each child under one who receives the payment, and treats the child as under one all year. The 2027-28 figure is 26/52 of the full-year difference.

`run.py` (population) checks that every Scottish child under one in receipt is paid £1,518.40 in `standard` and £2,080.00 in `full_year`, that nobody else's payment changes, and that the change in household net income equals the change in the payment.

### Disclosure rule

A figure is published only if it rests on at least 3 survey households (unique `source_household_id`; Microcosm holds several rows for each survey household), the dashboard's floor. The decile breakdown is published only if every decile with a recipient has at least 3. Until 4 December 2026 the floor here was 30, and no population figure was published.

## Results

### Population

| | PolicyEngine estimate | Survey households | Official |
| - | -: | -: | -: |
| Children under one in Scotland | about 46,000 | 30 | |
| Of which receiving the Scottish Child Payment, and so the higher rate | about 15,300 | 10 | 12,000 (Budget chapter 6; SFC Figure S5.9) |
| Cost in 2027-28, October to March | £4.3m | 10 | £3.5m (Budget chapter 1); £3.4m (SFC Figure S5.5) |
| Cost in a full year at 2027-28 rates | £8.6m | 10 | £6.7m (12,000 × £10.80 × 52 weeks) |

The estimate rests on 10 survey households, so it is imprecise. All of its gap from the official figures comes from the number of children: the model pays each one £10.80 a week more. The 2027-28 cost is 26/52 of the full-year cost, which treats every recipient as under one for all 26 weeks.

There is no breakdown by income decile: at least one decile with a recipient rests on fewer than 3 survey households. `results.json` records `"headline_published": true` and `"deciles_published": false`.

The official figures are consistent with each other:

| | Source | Figure | Arithmetic on 12,000 children |
| - | - | -: | - |
| Children | Budget chapter 6; SFC Figure S5.9 | 12,000 | |
| Cost, 2027-28 | Budget chapter 1 | £3.5m | 12,000 × £10.80 × 26 weeks = £3.4m |
| Cost, 2027-28 | SFC Figure S5.5 | £3.4m | as above |
| Cost, 2028-29 (first full year) | SFC Figure S5.5 | £7.0m | 12,000 × £11.15 × 52 weeks = £7.0m (£41.35 less £30.20, SFC Figure S5.3) |

### Example families, 2027-28 (`households.py`)

Constructed households in Scotland that rent privately (£550 and £650 a month, in the model's default rental market area, Lothian) and claim everything they are eligible for. Universal Credit and Child Benefit are the same in every run, so each gain in net income equals the rise in the payment. `households.py` enters a council tax band but no bill, so Council Tax Reduction is £0 in every run and net income is before council tax.

| Family | Payment, standard rate | Gain, 2027-28 (October to March) | Gain, full year |
| - | -: | -: | -: |
| Lone parent aged 24, earning £10,000, baby | £1,518.40 | £280.80 | £561.60 |
| Couple, one earner on £18,000, baby and child aged 4 | £3,036.80 | £280.80 | £561.60 |

£280.80 = £10.80 × 26 weeks; £561.60 = £10.80 × 52 weeks.

**Where the payment ends.** The couple's only qualifying benefit is Universal Credit. With the earner on £68,500 it receives £9.25 of Universal Credit and the whole payment; on £68,600 it receives neither. Net income falls by:

| | £ a year |
| - | -: |
| Standard rate for both children | 3,015 |
| 2027-28 with the higher rate from October | 3,296 |
| A full year at £40 | 3,577 |

## Reproduce

From the repository root (the population run needs the certified dataset: `HUGGING_FACE_TOKEN`, or `--dataset` with a local copy of the certified file):

```bash
uv run --no-project --with 'policyengine[uk]==6.22.0' --with h5py python -I analysis/scp-under-one/run.py
uv run --no-project --with 'policyengine[uk]==6.22.0' --with h5py python -I analysis/scp-under-one/households.py
```
