# Candidate reforms

Only what the 3 December statement announces is a policy in the dashboard's dropdown; everything decided before it, Scottish or UK, is baseline (María Juaristi, 1 December 2026). So there are two tables: the statement's candidates, and the decisions already in the baseline.

Routes were written for policyengine-uk 2.151.0 (the bundle then; the repo now runs 2.179.2 with Microcosm build b891aa69, certified in policyengine 6.20.3) unless stated; every modifier named here also runs on 2.175.4, 2.177.7 and 2.179.2 (`pytest -m engine`).

## Candidates for the statement: dropdown policies only if announced

Ranked by likelihood. Every entry in `reforms.py` is a placeholder until the Budget is published. Each has a value for every policy year from 2027-28 to 2031-32 (the list was written before 2026-27 was added for the £100 Household Energy Payment): a held threshold or rate keeps the same value, and an uprated amount rises each year with the forecast's September CPI, to the nearest 5p.

| # | Measure | Likelihood | Plausible range | Route | Data or model need |
|---|---|---|---|---|---|
| 1 | Starter and basic thresholds raised | High | 0% to 7.4%; central case 3.5% on the full thresholds: £17,116 and £30,559 (encoded 4,546 and 17,989) | dashboard-param | Baselines differ by release (#1) |
| 1b | Starter and basic thresholds frozen in cash (`starter_basic_thresholds_frozen`) | Low | Held at the 2026-27 £16,537 and £29,526 (encoded 3,967 and 16,956), a yield against CPI uprating to 4,103 and 17,536; the alternative to row 1, never both | dashboard-param (`rates[1].threshold`, `rates[2].threshold`) | Held to 2030-31, rising with the allowance in 2031-32; a one-year freeze needs each later year's value |
| 1c | Higher and advanced thresholds frozen beyond 2028-29 (`upper_thresholds_freeze_extended`) | Medium | Held at £43,662 and £75,000 (encoded 31,092 and 62,430) to 2030-31, or lowered; the release uprates them from 2029-30 | dashboard-param (`rates[3].threshold`, `rates[4].threshold`), `first_year` 2029 | Extends the baseline row `upper_thresholds_frozen`; the top threshold (`rates[5]`, 125,140) is uprated from 2029-30 too and is added only if frozen |
| 1d | Higher rate threshold raised to £48,000 (`higher_threshold_48k`) | Low | £48,000 total income from 2027-28 (encoded 35,430 = 48,000 − 12,570), held to 2030-31; FAI: about −£670m in 2027-28 after behaviour | dashboard-param (`rates[3].threshold`) | Clashes with row 1c (same path): keep one at G1, never both. £911 a year less tax at £50,000 in 2027-28 (4,338 × 21p) |
| 2 | Scottish property income rates | Medium | Central case +4p on each band (the rest of the UK is 4p above its main rates from April 2027); +2p or 0 the alternatives, or deferred | dashboard-structural (`measures/scottish_property_rates.py`, `add_on=0.04`) | One add-on, or one a band (`add_on` a mapping by band name); thin records (#2). FAI Table 5 (p. 23) options: match UK +4pp (23/24/25/46/49/52%), "budget neutral" 1 (26/27/28/49/50/50%), "budget neutral" 2 (23/25/27/50/52/55%) |
| 3 | Air Departure Tax | Medium | Match UK APD | ledger | Not a household measure |
| 4 | Non-domestic rates | Medium | Poundage frozen or CPI-linked | ledger | Business tax |
| 5 | Rate changes | Low | ±1p on intermediate or higher | dashboard-param | Income tax base (#7) |
| 5a | Starter rate to 20% (`starter_rate_20`) | Low | 19% to 20% from 2027-28; FAI: about +£107m in 2027-28 after behaviour, up to about £40 a year each on 2026-27 thresholds (£41 on the 2027-28 band) | dashboard-param (`rates[0].rate`) | Clashes with nothing |
| 5b | New band before the 42% rate | Low | – | dashboard-structural | Bracket insert |
| 6 | Scottish Child Payment raised | Low | £29.20 at 3.5% CPI is in the baseline; a rise above inflation is possible | dashboard-param | The measure sets the under-one total too (a baby is paid it in place of the standard rate); the overlay stays as it is |
| 7 | Scottish Carer Supplement raised | Low | £12.10 at 3.5% CPI is in the baseline (Scottish benefits are uprated by CPI) | dashboard-param | Supplement not uprated on 2.151.0 (#1) |
| 8 | Council tax freeze or cap | Low | Freeze, a cap of 3–5%, or local discretion; no cap expected | dashboard-structural (`measures/council_tax_freeze.py`): `council_tax_freeze`, and `council_tax_cap` at 3% (`council_tax_growth_change("scotland", 2027, 0.03)`), never both | g = weight growth; gross base looks low (#4). The baseline is the OBR's 3.86% (about 3.7% a bill), so the 3% cap binds (bills about 0.7% below the baseline, every council going to the cap). A cap at or above about 3.7% changes no bill here: don't run it, record it on the ledger |
| 9 | Young parent top-up | Low | £0 to about £100 a month a family | dashboard-structural (`measures/young_parent_top_up.py`) | No variable; paid through SCP, on top of the baseline's under-one premium (#6) |
| 10 | LBTT, including ADS | Low (review ongoing) | ADS 8% to 10%, or nil band raised | dashboard-param | Purchases are a seeded draw |
| 11 | ADP changes | Low | – | not-computable | ADP carried as PIP (#6) |

Spending measures (bus fares, breakfast clubs, childcare, housing, public sector pay) go in the ledger only.

Sources for rows 1b, 1c, 1d, 2, 5a and 8 (read on 2 December 2026):

- Fraser of Allander Institute, [Scotland's Budget report 2027-28 (PDF)](https://fraserofallander.org/wp-content/uploads/2026/11/Scotlands-Budget-Report-2027-28.pdf) (27 November 2026): rows 1d and 5a are its two illustrative income tax options (p. 20, Table 3; summarised on p. 12), and its Table 5 (p. 23) gives the property income options listed under row 2.
- Fraser of Allander Institute, [Scotland's Budget report 2027-28](https://fraserofallander.org/scotlands-budget-report-2027-28/) (27 November 2026) and [nine things to watch on 3 December](https://fraserofallander.org/scotlands-budget-nine-things-to-watch-on-3-december/) (1 December 2026): the open income tax question is the starter and basic thresholds (raised with inflation, by more, or frozen); no explicit council tax cap is expected.
- Scottish Daily Express, [2 December 2026](https://www.scottishdailyexpress.co.uk/news/politics/former-cbi-scotland-boss-says-37937307): a "stealth" threshold change is floated; IFS's David Phillips is reported saying the manifesto's wording leaves open freezing or lowering the higher or advanced threshold.
- IFS, [outlook for Scottish Government funding](https://ifs.org.uk/articles/scottish-budget-2027-28-outlook-scottish-government-funding): not read (HTTP 403); known from a search summary only, which says the SNP pledged to keep raising the starter and basic thresholds. That reading conflicts with FAI's, which finds no threshold pledge in the manifesto.
- Property income at +4p: inferred from the rest of the UK's 24%, 44% and 49% from April 2027 (row `ruk_property_rates` below), not from a forecast of the statement.

## Decided before the statement: baseline, not dropdown policies

In every run (`docs/METHOD.md`, Baseline). Rows in `reforms.py` are ledger rows with `in_baseline=True` and their `origin`, never placeholders and never costed. A statement line that restates one is recorded on its row; a line that settles a baseline assumption (the premium's start date) edits the overlay; a change beyond the earlier decision, such as a higher premium or a standard rate above £29.20, becomes a measure.

| Item | Decided (`origin`) | In the baseline | Registry row |
|---|---|---|---|
| Higher, advanced and top thresholds frozen at £43,662 / £75,000 / £125,140 to 2028-29 | Scottish Budget 2026-27 (`scottish_budget_2026_27`) | In the release | `upper_thresholds_frozen` |
| Scottish Child Payment premium for children under one: £40 a week in total, from a date during 2027-28 | Scottish Budget 2026-27 (`scottish_budget_2026_27`) | Overlay (`CURRENT_POLICY`): £34.60 a week over 2027-28 (half a year on the SFC's timing), then £41.35, £42.15, £43.10 and £44.00 in 2028-29 to 2031-32 | `scp_under_one_premium` |
| Benefit cap mitigation through Discretionary Housing Payments | Existing policy (`existing_policy`) | Overlay modifier (`current_policy_modifiers`): for families on Housing Benefit or on Universal Credit with an amount for rent, 27% of the cap reduction or of the rent still to be met, whichever is lower (the share that matches the 2025-26 outturn), from 2024-25 | `benefit_cap_mitigation` |
| Savings income at 24%, 44% and 49% from April 2027, UK-wide | UK Autumn Budget 2026 (`uk_autumn_budget_2026`) | In the release | `uk_savings_rates` |
| Pension Tax Allowance, 2027-28 to 2029-30 | UK Autumn Budget 2026 (`uk_autumn_budget_2026`) | In the release | `uk_pension_tax_allowance` |
| Property income at 24%, 44% and 49% outside Scotland from April 2027 | UK Autumn Budget 2026 (`uk_autumn_budget_2026`) | In the release | `ruk_property_rates` |
| Two-child limit removed from Universal Credit from April 2026 | UK Budget 2025 (`uk_budget_2025`) | In the release | `uk_two_child_limit_removed` |
| Scottish benefits uprated by September 2026 CPI (3.5%) | Existing policy (`existing_policy`) | In the release, on the overlay's CPI | `scp_uprating` (£29.20 a week in 2027-28) and `carer_supplement_uprating` (£12.10), the two a statement is likely to restate, and `other_benefits_uprating` for the rest |
| Scottish council tax rises of 2025-26 and 2026-27 | Councils (outturn) | Overlay growth: average Band D outturn, then the OBR's 3.86% from 2027-28 | – |
| Council tax set by councils in 2027-28, with no freeze or cap | Existing policy (`existing_policy`) | Overlay growth: the OBR's 3.86% from 2027-28 | `council_tax_by_councils` |
| Land and Buildings Transaction Tax unchanged | Existing policy (`existing_policy`) | In the release | `lbtt_unchanged` |
| £100 Household Energy Payment, a council tax rebate (Bands A to D, and Council Tax Reduction recipients in Bands E to H) | Set out on 30 November 2026 and in the Budget, paid in 2026-27 | Not in the baseline: it is the measure `council_tax_energy_credit`, in 2026-27, as the Government's distributional analysis counts it among the Budget's decisions (María Juaristi, 3 December 2026): `measures/energy_payment_scotland.py` with a Council Tax Reduction route. Incomes under current law, as in the outlook, exclude it | – |
| Council tax Bands I and J, from April 2028 | Scottish Budget 2026-27; Bill introduced 18 November 2026 | Not modelled: the model has Bands A to H only (#5) | `council_tax_new_bands`, among the policies we do not model |
| Child Winter Heating Payment, Winter Heating Payment, Best Start Grant and Foods, Young Carer Grant, Job Start Payment, Carer Additional Person Payment | Existing payments | Not modelled: no variables (#6) | – |

## Official figures to reconcile against

- Scottish Fiscal Commission, Scotland's Economic and Fiscal Forecasts (Budget day): policy costings, income tax by band, social security by payment. January 2026 edition: Scottish income tax £22,828m in 2027-28; income tax policy costings −£50m (2026-27), +£72m (2027-28); under-one premium £3.5m (2027-28) and about £7m a year from 2028-29 (now in the baseline, so not reconciled).
- Scottish Government tax ready reckoners 2026-27 (include behaviour): +1p starter £110m, basic £258m, intermediate £154m, higher £101m, advanced £25m, top £4m; higher threshold +£1,000 −£141m.
- Scottish Government distributional analysis of the Budget.
- HMRC Scottish income tax outturn 2024-25.
