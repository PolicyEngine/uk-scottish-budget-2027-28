# Scottish income tax rates on property income: example landlords, 2027-28

Analysis for the PolicyEngine post on the property income rates in the Scottish Budget 2027-28 ([policyengine-app-v2 #1653](https://github.com/PolicyEngine/policyengine-app-v2/pull/1653)). It reads no dashboard results (`public/`, `results.json`) and no survey data: it runs household simulations and writes `results.json` in this folder. It holds no population figure: the post's population figures come from the dashboard's `results.json` and from [#68](https://github.com/PolicyEngine/uk-scottish-budget-2027-28/pull/68).

## The measure

The [Scottish Budget 2027-28](https://www.gov.scot/publications/scottish-budget-2027-to-2028/pages/2/) proposes income tax rates on property income six points above the main Scottish rates in every band: 25%, 26%, 27%, 48%, 51% and 54% (Table 2.01). The rest of the UK charges 24%, 44% and 49% from April 2027.

## Method

Engine: policyengine-uk 2.179.2, certified in policyengine 6.22.0, through the repository's household code (`scottish_budget.household`) on the forecast overlay (OBR, October 2026). Static.

Each landlord is a single adult with the earnings or pension and the rental profit stated. Rental profit is after allowable expenses, with no finance costs. Employees are aged 45 and the retired landlord 70, on the full new State Pension (£13,036.40 in 2027-28 in the model).

| Run | What it stands for |
| - | - |
| `main_rates` | Scottish taxpayer, property income at the main Scottish rates (19% to 48%) |
| `budget_rates` | Scottish taxpayer, six points more on taxable property income (`measures/scottish_property_rates.py`, `add_on=0.06`) |
| `england` | The same person on the rest-of-UK schedule (`pays_scottish_income_tax` false) |
| `no_rent` | The same Scottish taxpayer without the rental profit |

Both Scottish runs use the band limits the Budget announced (£16,676 and £30,117; the model's baseline has £16,673 and £30,106).

The model has no parameter for Scottish property income rates. The measure adds 6% of `taxable_property_income_after_allowances` to `property_income_tax`, which equals charging 25% to 54% band by band because the rise is the same in every band. The script checks that the Budget's rates raise `property_income_tax`, and total `income_tax`, by exactly 6% of taxable property income for every landlord.

## Results

Income tax on the rental profit (`property_income_tax`), £ a year, 2027-28:

| Landlord | Main rates | Budget's rates | England | Budget's rates less England | Band arithmetic at the Budget's rates |
| - | -: | -: | -: | -: | - |
| £30,000 salary, £10,000 rent | 2,098.83 | 2,698.83 | 2,400.00 | +298.83 | 117 × 26% + 9,883 × 27% |
| £45,000 salary, £5,000 rent | 2,100.00 | 2,400.00 | 1,200.00 | +1,200.00 | 5,000 × 48% |
| £50,000 salary, £15,000 rent | 6,300.00 | 7,200.00 | 6,546.00 | +654.00 | 15,000 × 48% |
| £90,000 salary, £10,000 rent | 4,500.00 | 5,100.00 | 4,400.00 | +700.00 | 10,000 × 51% |
| £130,000 salary, £20,000 rent | 9,600.00 | 10,800.00 | 9,800.00 | +1,000.00 | 20,000 × 54% |
| Retired, State Pension, £25,000 rent | 5,042.80 | 6,542.80 | 6,000.00 | +542.80 | 3,639.60 × 25% + 13,441 × 26% + 7,919.40 × 27% |
| £20,000 rent only | 1,444.94 | 1,890.74 | 1,783.20 | +107.54 | 4,106 × 25% + 3,324 × 26% |

At the Budget's rates all seven pay more on the rental profit than in England. At the main rates five of the seven would pay less.

## Reproduce

```bash
uv run --extra model python analysis/property-income-households/households.py
```

The repository pins policyengine 6.22.0. The script needs no dataset and no token, so it also runs without the project environment:

```bash
uv run --no-project --python 3.13 --with 'policyengine[uk]==6.22.0' python -I -c "import sys, runpy; sys.path.insert(0, 'src'); runpy.run_path('analysis/property-income-households/households.py', run_name='__main__')"
```

Rerun on 4 December 2026 on policyengine 6.22.0: every figure equals the earlier run's, to the penny. The script reads no survey data, and the release keeps policyengine-uk 2.179.2.
