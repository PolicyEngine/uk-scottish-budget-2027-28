<!-- if:draft -->
> {{prose:draft_note|delete this note before release. Draft template: no figure here is a result. render_post.py fills each double-bracket marker from PolicyEngine's published results}}

<!-- end -->
In the Scottish Budget on 3 December 2026, the Finance Secretary {{prose:statement|the statement in one sentence: the household measures, linked to the gov.scot Budget document}} This briefing sets out what the {{count}} for households in our [Scottish Budget 2027-28 dashboard](https://www.policyengine.org/uk/budgets/scottish-2027-28) would do, how our estimates compare with the Scottish Fiscal Commission's costings, and which measures we don't model.

Key results for Scotland, from PolicyEngine's static microsimulation:

- {{prose:key_cost|sentence on cost in 2027-28 and 2031-32}}
<!-- if:package -->
- In 2027-28, average household net income changes by {{decile:package:2027:1}} a year in the lowest income decile and by {{decile:package:2027:10}} in the highest.
<!-- end -->
<!-- if:!package -->
- {{prose?:key_incomes|sentence on incomes by decile, measure by measure, or delete}}
<!-- end -->
<!-- if:winners -->
- In 2027-28, {{winners:2027:gain_share}} of people live in households whose net income rises by more than £1 a year, and {{winners:2027:lose_share}} in households whose net income falls by more than £1.
<!-- end -->
<!-- if:poverty -->
- The share of children in relative poverty after housing costs goes from {{poverty:package:ahc:2027:baseline_rate}} under current law to {{poverty:package:ahc:2027:reform_rate}} with the measures in 2027-28.
<!-- end -->
<!-- if:ruk -->
- With the measures, {{ruk:with_measures:2027:share_paying_less}} of Scottish income taxpayers pay less income tax than they would on the rest-of-UK schedule in 2027-28, against {{ruk:current_law:2027:share_paying_less}} under current law.
<!-- end -->

These figures cover only the measures in Table {{tab:measures}}, and none of the Budget's other measures.

_[Use PolicyEngine's Scottish Budget 2027-28 dashboard](https://www.policyengine.org/uk/budgets/scottish-2027-28) to explore the results by measure, year and household._ {{prose?:calculator|if the calculator is live: a sentence saying readers can calculate the effect on their own household; otherwise delete}}

## What the Budget does for households

**Table {{tab#measures}}: The measures we model**

{{block:table_measures}}

Sources: {{prose:sources|gov.scot Scottish Budget 2027-28, linked; Scottish Fiscal Commission, linked}}

We score these measures against current law and the decisions made before the statement (Table {{tab:baseline}}). A statement line that restates one of those decisions is in the baseline and has no figure below.

**Table {{tab#baseline}}: Decisions made before the statement, in our baseline**

{{block:table_baseline}}

<!-- if:unmodelled -->
The Budget makes other changes. [Measures outside our estimates](#measures-outside-our-estimates) lists those we don't model.

<!-- end -->
## The combined effect

<!-- if:!one -->
We run the measures together in a single simulation for each year, alongside a run of each measure on its own.

<!-- end -->
### Cost to the Scottish budget

{{prose?:cost|one to three sentences on cost by measure and year}}

{{block:figure_cost}}

**Table {{tab#cost}}: Cost to the Scottish budget by measure, static (£ million)**

{{block:table_cost}}

A negative number is a cost. Each estimate is the change in households' net income with its sign reversed, in cash terms, before any block grant adjustment. Where a measure also changes Universal Credit or council tax, part of it falls on the UK Government or councils.

<!-- if:!one -->
A run of one measure leaves out how measures interact, so the measures' own figures need not add up to those for all measures together.

<!-- end -->
<!-- if:costings -->
We explain the differences from the Commission [below](#how-our-estimates-compare-with-the-official-costings).

<!-- end -->
### Household net income by Scottish income decile

{{prose?:deciles|one to three sentences on deciles; explain any decile that moves the other way to the rest}}

{{block:figure_deciles}}

**Table {{tab#deciles}}: Average change in household net income by Scottish income decile, 2027-28 (£ a year)**

{{block:table_deciles}}

Deciles rank people in Scotland by their household's net income under current law, adjusted for household size, with each decile holding a tenth of people in Scotland.

<!-- if:winners -->
### People in households that gain and lose

**Table {{tab#winners}}: Share of people in Scotland by the change in their household's net income, all measures together**

{{block:table_winners}}

A household gains or loses when its net income changes by more than £1 a year.

{{prose?:winners|one or two sentences on who gains and loses, and which measure accounts for it}}

<!-- end -->
<!-- if:poverty -->
### Relative child poverty

{{block:figure_poverty}}

**Table {{tab#poverty}}: Children in relative poverty in Scotland, all measures together**

{{block:table_poverty}}

A child is in relative poverty when their household's income is below 60% of the UK median in the same year. The change in children is to the nearest 100. Figures may not subtract exactly because of rounding. Scotland's statutory targets also use absolute poverty, low income with material deprivation and persistent poverty, which this briefing does not estimate.

<!-- end -->
<!-- if:gini -->
### Inequality

The Gini index of income inequality in Scotland changes by {{gini:bhc:2027}} before housing costs and by {{gini:ahc:2027}} after housing costs in 2027-28. {{prose?:gini|one sentence on later years, or delete}}

<!-- end -->
<!-- if:bands -->
### Council tax bands

{{block:figure_bands}}

Figure {{fig:bands}} shows each band's average across all households in the band in Scotland. {{prose?:bands|one sentence, or delete}}

<!-- end -->
<!-- if:councils -->
### Council areas

{{prose?:councils|optional section: --councils includes it once the council check and its disclosure check are signed off; one or two sentences, or delete}}

{{block:figure_councils}}

Council figures come from a separate local-area dataset, which reweights the Scottish sample to each council, so they do not add up to the Scotland-wide figures exactly. Differences between councils come out narrower than in official figures. All measures together adds up the measures' own figures for a council, and is withheld where any of them is withheld. {{prose?:councils_tax|if a council tax measure is shown: it follows the council tax bills households report in the survey, not each council's rates; otherwise delete}}

<!-- end -->
<!-- if:ruk -->
### Scottish taxpayers and the rest of the UK

**Table {{tab#ruk}}: Scottish income taxpayers compared with the rest-of-UK income tax schedule**

{{block:table_ruk}}

The remaining taxpayers pay within £1 a year of the same. The comparison changes only the income tax schedule and holds everything else as in Scotland.

<!-- end -->
<!-- if:curve -->
{{block:figure_curve}}

<!-- end -->
<!-- if:households -->
## Example households

**Table {{tab#households}}: Net income of example households, 2027-28 (£ a year)**

{{block:table_households}}

These are constructed households, not households in the survey. Each claims every benefit it is eligible for, and net income is after council tax, from Scotland's average Band D charge and the household's band. {{prose?:households|one or two sentences, or delete}}

<!-- end -->
## Measure by measure

{{block:paragraphs_measures}}

<!-- if:costings -->
## How our estimates compare with the official costings

We compare each measure with the Scottish Fiscal Commission's costing. {{prose:official_source|a sentence linking the Commission's December 2026 publication}} For a tax measure the Commission publishes a static costing, which we compare ours with, and a costing after behaviour, which we show beside it. For a social security measure it publishes one figure.

**Table {{tab#official}}: PolicyEngine and Scottish Fiscal Commission costings by measure (£ million)**

{{block:table_official}}

A negative number is a cost. Where the Commission publishes one figure, it is in its static row, and its row after behaviour reads "not published".

Why each differs:

{{block:bullets_gaps}}

<!-- end -->
<!-- if:outlook -->
## The outlook under current law

Our baseline projects incomes in Scotland under current law, on the OBR's October 2026 forecast, before any measure in the statement.

{{block:figure_outlook}}

**Table {{tab#outlook}}: Incomes and relative child poverty in Scotland under current law**

{{block:table_outlook}}

Median income is equivalised household net income, in 2027-28 prices. {{prose?:outlook|one or two sentences on the path, or delete}}

<!-- end -->
## Measures outside our estimates

<!-- if:unmodelled -->
**Table {{tab#unmodelled}}: Measures we don't model**

{{block:table_unmodelled}}

<!-- end -->
Our baseline leaves out some current Scottish payments, which the model has no variables for: Child Winter Heating Payment, Winter Heating Payment, Best Start Grant and Best Start Foods, Young Carer Grant, Job Start Payment and Carer Additional Person Payment. It leaves out council tax Bands I and J, which apply from April 2028 to homes worth over £1 million. It also leaves out the £100 credit on council tax accounts announced on 30 November 2026, which falls in 2026-27, before the Budget's years.

## Limitations

These results:

- hold behaviour fixed: people work, earn, save and spend as they would without the measures;
- cover only the measures in Table {{tab:measures}}, and no spending other than cash payments to households;
- rest on a baseline without the payments listed above, so the baseline incomes of some low-income families run below their actual incomes;
- treat Adult Disability Payment as Personal Independence Payment, and are not calibrated to Social Security Scotland's caseloads for Adult Disability Payment and Carer Support Payment;
- {{prose:baseline_assumptions|the baseline's assumptions as decided for the final run: the under-one premium's start date and benefit cap mitigation take-up, from METHOD, Baseline}};
- {{prose?:limits|further limits that apply to the published measures, from their caveats, or delete}};
- use the council tax bill each survey household reports, and cover main homes only.

## Methodology

Our estimates come from PolicyEngine's [Scottish Budget 2027-28 dashboard](https://www.policyengine.org/uk/budgets/scottish-2027-28): {{label}}. The data are [Microcosm UK](https://www.policyengine.org/uk/model/data), built from 2024-25 survey data and projected to each year. Prices and earnings follow the Office for Budget Responsibility's [October 2026 Economic and fiscal outlook](https://obr.uk/efo/economic-and-fiscal-outlook-october-2026/) in every simulation, with and without the measures; the Scottish Fiscal Commission's costings rest on its own December 2026 forecast.

- **Static.** Each estimate holds behaviour fixed.
- **Years.** Each figure is for a fiscal year, April to March, from 2027-28 to 2031-32, in cash terms unless we say otherwise. A change that stops early returns to current law afterwards.
- **Baseline.** Current law and the decisions in Table {{tab:baseline}}.
- **Net income.** Earnings, pensions, other income and benefits, less direct taxes, council tax, student loan repayments and pension contributions.
- **Withheld figures.** We withhold a figure that rests on fewer than three survey households, and other figures where subtraction would give it back. The tables read "withheld" in its place, and a chart has no bar there and says so.

Every PolicyEngine figure in this briefing comes from the dashboard's published results (SHA-256 starting {{sha}}). Every official figure comes from the Scottish Budget 2027-28 documents or the Scottish Fiscal Commission's December 2026 publication, linked above.

{{prose?:funding|funding line, if any}}
