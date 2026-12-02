# Method

Status: pre-release template. Every measure is a placeholder, except the decisions made before the Budget, which are in the baseline (below).

## Model and data

- Model: PolicyEngine UK, a static microsimulation model of the UK tax and benefit system.
- Engine and data pair (locked in `uv.lock`): the certified bundle in policyengine.py 6.20.3, which pins policyengine-uk 2.179.2 and policyengine-core 3.34.10 and certifies Microcosm build `uk-frs-calibration-attempt-20261122T100732Z-b891aa69` (SHA-256 `ae116bc3cff798fe68df253083f0b26d779e02a0a818ee68df7d29fbc557165a`, Hugging Face dataset `policyengine/populace-uk-private`, `releases/microcosm-uk-2024-25-national/uk-frs-calibration-attempt-20261122T100732Z-b891aa69/microcosm_uk_2024_25.h5` at revision `a80a4bf70ab4ffeac77357fe0633d3cee4ce7401`), the national build made on that engine. Council results use the bundle's local-area file (Geography, below). Every figure is labelled "build b891aa69, policyengine-uk 2.179.2, certified in policyengine 6.20.3". The repo moved to this bundle on 26 November 2026 from build 6f918b81 on policyengine-uk 2.177.7, which no policyengine.py release covered. A bundle switch is the `policyengine[uk]` pin in `pyproject.toml` and the one constant `DATA_BUILD` in `src/scottish_budget/data_build.py`. A run records the versions it loaded and the dataset's SHA-256 in `results.json` and `receipt.json`; nothing is typed in by hand.
- Every population simulation is built in `src/scottish_budget/engine.py` through `pe.uk.managed_microsimulation`. With no `--dataset`, policyengine.py downloads the certified file into `./data/` at the repository root (git-ignored) and checks its SHA-256; a named file must have the same SHA-256. Before any data load the run refuses an installed policyengine, policyengine-uk or policyengine-core, or a policyengine.py bundle, other than `DATA_BUILD`'s. At G0, `scottish-budget freeze` checks the installed packages, policyengine.py's pins, the build's own release manifest and the dataset file a run would load (fetched as runs fetch it) against `DATA_BUILD`, and `engine_matches_build` is true only if all four agree.
- 2.179.2, like 2.174.1 and 2.177.7, has the UK Budget 2026 measures (Pension Tax Allowance, household energy payment; from 2.170.2) and uprates the carer supplement (from 2.165.1), so those limits do not apply on the pinned engine (issue #1). The 6.11.1 to 6.14.0 bundles pinned 2.151.0, which lacked all three.

## Forecast

Every simulation, baseline and reform alike, runs on the OBR's October 2026 forecast (`src/scottish_budget/forecast/obr_october_2026.json`, the file the Autumn Budget 2026 dashboard uses), applied before data load. policyengine-uk 2.151.0 shipped the March 2026 forecast, so without the overlay 2027 CPI was 2.0% rather than 3.42%. policyengine-uk 2.174.1 already ships the October 2026 forecast (2.177.7 and 2.179.2 add series but change none of the overlay's) for CPI, RPI, average earnings and CPIH: 73 of the overlay's 103 year values equal the engine's, and the other 30 differ slightly (CPI AHC by 0.02 points, house prices, per-capita GDP and similar). The overlay sets values rather than adding to them, so it does not apply twice; whether to keep it is open. It also sets fuel duty from 1 July 2027, when Budget 2026 ends the 5p cut (60.59p, then RPI each April). Before that the engine's own rates stand, and 2027-28 blends the rates in force by days, as the engine does: 52.95p to 30 June 2027, 60.59p from 1 July, and the next RPI step from 1 April 2028 (#17). On the OBR path the overlay's fuel duty equals the engine's in every year. Fuel duty is reserved, so if the Scottish Fiscal Commission's forecast replaces the OBR's RPI on the day, the integrator also decides whether the fuel duty steps from 2028 follow the SFC's RPI or stay on the OBR's, and records that beside the forecast choice. On the day, the integrator decides whether Scottish earnings and prices should follow the Scottish Fiscal Commission's 3 December forecast instead, and records the choice here.

The forecast file gives every series to 2031, the last policy year (2031-32), except mortgage interest. The OBR's October 2026 tables forecast mortgage interest payments to 2029 only, so 2030 and 2031 take policyengine-uk's own rate, 5.53% a year: the OBR's November 2025 forecast for 2030, which the engine holds in later years. It grows mortgage interest, and so incomes and poverty after housing costs, and landlords' finance costs, in 2030-31 and 2031-32.

## Baseline

Measures are scored against a baseline of current law and the decisions made before the 3 December statement, the same in every run: population runs, the example households and the calculator (María Juaristi, 1 December 2026). Only what the statement announces is a policy in the dashboard's dropdown. The decisions made before it are listed as baseline rows, each with where it was decided, and are never costed; a statement line that restates one is recorded on its row.

- **Current law on the release**: policyengine-uk 2.179.2 on the forecast above. It already has the Scottish Budget 2026-27's frozen higher, advanced and top thresholds (£43,662, £75,000 and £125,140 to 2028-29) and the CPI uprating of Scottish benefits, and the UK decisions that bear on Scottish households: savings income, and property income outside Scotland, taxed at 24%, 44% and 49% from April 2027 (UK Autumn Budget 2026); the Pension Tax Allowance from 2027-28 (UK Autumn Budget 2026); and Universal Credit without the two-child limit from April 2026 (UK Budget 2025).
- **Added on top**, because the release lacks them (`src/scottish_budget/forecast/__init__.py`, `CURRENT_POLICY` and `current_policy_modifiers`):
  - The Scottish Child Payment premium for children under one (Scottish Budget 2026-27): £40 a week in total, from a date during 2027-28 that is not yet set. On the Scottish Fiscal Commission's timing (£3.5m in 2027-28 against about £7m a year after) it is paid for half of 2027-28, so a child under one gets £34.60 a week over the year (the standard £29.20 plus half the £10.80 premium). From 2028-29 the full rate: £41.35 a week, £42.15 in 2029-30, £43.10 in 2030-31 and £44.00 in 2031-32, as the premium rises each April with September CPI, to the nearest 5p, as the standard rate does (the Commission's method; it costs the premium in every year to 2030-31, and 2031-32 follows the same way). The release has the premium as a contributed reform, off by default; the baseline switches it on in every year to 2031-32.
  - Benefit cap mitigation through Discretionary Housing Payments (existing policy): each capped family in Scotland that can get a DHP, as it receives Housing Benefit or Universal Credit that includes an amount for rent (checked for each family, not each home), gets its cap reduction, no more than its rent, from 2024-25, when the Scottish Government funded £7.8m of benefit cap mitigation. Every eligible family is assumed to claim, though councils spent £5.4m of a £9.5m budget for it in 2025-26 (Scottish Government DHP statistics), so the baseline may mitigate more than councils pay; the first data run compares the modelled cost with that outturn, and if the model is several times higher, take-up is scaled to it. A modifier pays it (`measures/benefit_cap_mitigation.py`), since the release has no DHP variable.
  - Scottish council tax growth: the published rise in the average Band D for 2025-26 (8.83%) and 2026-27 (7.14%), in place of the OBR's 3.86%, which stands from 2027-28. The forecast file's entry gives the source and the conversion.
- **Not modelled**, as the release has no variable for them: Child Winter Heating Payment, Winter Heating Payment, Best Start Grant and Best Start Foods, Young Carer Grant, Job Start Payment and Carer Additional Person Payment; council tax Bands I and J for homes worth over £1m, from April 2028; and the £100 credit on council tax accounts announced on 30 November 2026, which falls in 2026-27, before the Budget's years: incomes shown for 2026-27, as in the outlook, exclude it. Low-income families' baseline incomes therefore run slightly low.

The parameter changes and the modifiers above enter the forecast fingerprint, so a figure made before a change to either is refused (`src/scottish_budget/fingerprint.py`). A guard test fails if the pinned release gains the premium or a DHP variable itself, so neither is paid twice after an engine move.

## Basis (declared once)

Every measure is scored in five fiscal years, 2027-28 to 2031-32 (`policy_years` in `src/scottish_budget/years.json`), and has a value for each: a change that stops early returns to current law afterwards. All figures use the basis in the same file:

| | |
|---|---|
| Period | Fiscal year, April to March; 2027 means 2027-28 |
| Gross or net | Gross cost or yield to the Scottish Government, before any block grant adjustment |
| Cash or accrued | Cash, nominal |
| Behaviour | Static: no behavioural response unless a measure says so |

Official Scottish Government ready reckoners and Scottish Fiscal Commission costings include behavioural responses, so static figures differ from them, most for the top bands.

## Data year

Microcosm is built from 2024-25 survey data and projected to each policy year on the forecast above.

## Measures

Each measure is a parameter change or a hand-written modifier against current law (`src/scottish_budget/reforms.py`, `src/scottish_budget/measures/`). Income tax thresholds are entered above the personal allowance: a starter band top of £17,116 encodes as 4,546. A measure with its own baseline (`baseline_parameter_changes`) is scored against that baseline.

A measure that acts only through an input the data lack is published as not computable, with the reason, and never as £0 (`data_limits.py`). A measure the model cannot represent yet is held as `needs-pe-uk-first` (`model_limits.py`).

## Distribution

Deciles are Scottish deciles of equivalised household net income: households in Scotland ranked against each other, weighted by people. Percentage changes are the change in net income over baseline net income in each decile. Winners and losers, child poverty (before and after housing costs) and council tax bands come from one run of all scored measures together, because they do not add up across measures.

Child poverty is relative poverty: household income below 60% of the median in the same year (`in_relative_poverty_bhc` and `in_relative_poverty_ahc`). Scotland's statutory child poverty targets also use absolute poverty, below 60% of the 2010-11 median held in real terms; the model has it (`in_absolute_poverty_fye2011_bhc` and `_ahc`), but the dashboard does not show it.

## Rest-of-UK comparison

Each example household has a twin with `pays_scottish_income_tax` set to False, so only the income tax schedule changes. The population comparison taxes every Scottish taxpayer on the rest-of-UK schedule in the same way.

Example households claim every benefit they are eligible for: in a hand-built household `would_claim_uc` and `would_claim_scp` default to true. A household marked not claiming has both set to false (UC on its benefit unit, SCP on its members), so it gets neither. Population figures use the take-up draws stored in Microcosm instead. Gaps to official costings that include behaviour are basis gaps, not take-up (`docs/RUNBOOK.md`, Gap reasons at G3).

Example households pay council tax. policyengine-uk holds council tax as an input that survey households carry and grows each year, so each example starts from a 2026-27 bill, Scotland's average Band D (Scottish Government, £1,653.44 without water and sewerage) times its band's statutory ratio, less the 25% single person discount where one adult lives there (policyengine-uk holds the discount but does not take it off), and grows it to the year by Scotland's council tax receipts growth net of household growth, the rule the engine applies to survey households' bills, read from each side: current law grows it, a freeze would keep it flat, a cap would grow it at the capped rate. Council Tax Reduction follows from the bill. The household calculator does the same with the household's own bill or its council's Band D (`docs/HOUSEHOLD_API.md`).

## Not modelled

Air Departure Tax, non-domestic rates, behaviour in Land and Buildings Transaction Tax purchases, and spending other than cash payments to households. These are recorded with the official costing.

## Disclosure

Public files carry no record identifiers or weights. A figure resting on fewer than 3 survey households is withheld. That is CD171's absolute floor, and it applies to every published figure: decile, council tax band and council cells, each measure's cost, winners and losers, child poverty, and Scotland against the rest of the UK. The floors are set in one file, `dashboard/src/lib/disclosureFloors.json`, which the pipeline and both public-data guards read. Microcosm holds several rows per survey household, so a figure counts distinct survey households (`source_household_id`), not rows. A change rests on the survey households whose net income changes by more than £1: a decile where two survey households gain is withheld, however many others it holds or move by pennies. Where no survey household's net income changes by more than £1, the figure rests on every survey household in the cell instead, so it is shown only if they are 3 or more, and it is then at most £1 a household. A share or rate needs 3 on every side, since each side can be had from the others by subtraction: the people who gain, lose or see little change; the children in and out of poverty before and after, and those whose status changes; the taxpayers who pay less, more or the same as in the rest of the UK. A measure's deciles add up to its cost, the council tax bands to the package's change, and the councils to Scotland's change. So when the withheld cells' movers together fall below the floor, the shown cell with the fewest movers is withheld too, and subtraction within the table cannot give the rest back. The measures together make the package, so tables by decile and by council are published per measure and never for the package: a package cell less the other measures' cells would give back a withheld one (exactly, where the measures do not interact). For the same reason no scored measure may contain another's changes (`docs/RUNBOOK.md`, G1). Differences between measures, and between a measure's years, are not otherwise checked. Nor are differences between scenarios: the same group under current law and with the measures, as in the rest-of-UK and child poverty rows. That is a choice, not an oversight: such a difference moves people between groups, and what it gives back is Microcosm's calibrated weight for the rows that move, an output of the data construction rather than a survey value. A withheld figure shows no count. A shown one shows its survey households only as a band (`<10`, `10–29` or `30+`), never as an exact count, since one count can be subtracted from another (#22).

## Geography

Most figures are for Scotland as a whole, from the national Microcosm file, which has no geography below region. Council figures (the map) come from the local-area file the same policyengine.py release certifies (`data_build.LOCAL_AREA`: build `uk-local-candidate-f100-s42-20261123T075147Z-7081d968`, SHA-256 `cf1c98acd76467cd8421df67820e49c9e8bfc4b4f64eb0af27adf88994d63a15`, made on policyengine-uk 2.179.2, like the national build). Each of its household rows sits in one council, with a weight calibrated to that council's population by age (ONS, mid-2025), households and tenure (Scotland's Census 2022), dwellings by council tax band (CTAXBASE 2025), employment, self-employment and pension income (HMRC Survey of Personal Incomes 2023-24) and Universal Credit households. A council's figures reweight the Scottish sample: about 1,500 survey households, each reused in several councils. The council table's Scotland total comes from this separate calibration, so it does not equal the Scotland-wide figures exactly.

Council runs use only the file's Scottish rows, written through policyengine-uk's dataset class so the projection rules the file declares (savings income, ISA income, energy prices) travel with them. On 1 December 2026 every Scottish household's net income came out the same, to the penny, as in a run on the whole file, under current law and under two measures.

Fit, checked on 1 December 2026 (issue #8):

- 951 of the 974 council targets are within 10%.
- Against figures it was not calibrated to, each council's share of Scotland's income tax is within 10% of HMRC's (2023-24) for 24 councils and within 25% for 31. Children receiving Scottish Child Payment are within 10% of Social Security Scotland's caseload (March 2026) for 23 councils and within 25% for all 32.
- Differences between councils come out narrower than in official figures, by about 30% for income tax per taxpayer: income tax in richer councils is understated and in some poorer ones overstated. Councils' shares of higher-rate taxpayers fit less well than their shares of all taxpayers.
- Council tax in the file is each survey household's reported bill, not its council's charge, so a council tax measure shown by council follows survey bills, not council rates.

All 32 councils are shown, per measure. A council cell resting on too few survey households is withheld by the disclosure floor, like any other cell. The map adds up the selected measures' cells, and withholds a council's sum when any part of it is withheld.
