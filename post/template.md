<!-- if:draft -->
> {{prose:draft_note|delete this note before release. Draft template: no figure here is a result. render_post.py fills each double-bracket marker from PolicyEngine's published results}}

<!-- end -->
In the Scottish Budget on 3 December 2026, the Finance Secretary {{prose:statement|the statement in one sentence: the household measures, linked to the gov.scot Budget document}} This briefing sets out what the {{count}} for households in our [Scottish Budget 2027-28 dashboard](https://www.policyengine.org/uk/budgets/scottish-2027-28) would do, how our estimates compare with the Scottish Fiscal Commission's costings, and which measures we don't model.

Key results for Scotland, from PolicyEngine's static microsimulation:

- {{prose:key_cost|sentence on cost in the first and the last year}}
<!-- if:!package -->
- {{prose?:key_incomes|sentence on incomes by decile, measure by measure, or delete}}
<!-- end -->
{{block:headlines}}

These figures cover only the measures in Table {{tab:measures}}, and none of the Budget's other measures.

_[Use PolicyEngine's Scottish Budget 2027-28 dashboard](https://www.policyengine.org/uk/budgets/scottish-2027-28) to explore the results by measure, year and household._ {{prose?:calculator|if the calculator is live: a sentence saying readers can calculate the effect on their own household; otherwise delete}}

## What the Budget does for households

**Table {{tab#measures}}: The measures we model**

{{block:table_measures}}

Sources: {{prose:sources|gov.scot Scottish Budget 2027-28, linked; Scottish Fiscal Commission, linked}}

<!-- if:baseline -->
We score these measures against current law and the decisions made before the statement (Table {{tab:baseline}}). A statement line that restates one of those decisions is in the baseline and has no figure below.

**Table {{tab#baseline}}: Decisions made before the statement, in our baseline**

{{block:table_baseline}}

<!-- end -->
<!-- if:!baseline -->
We score these measures against current law.

<!-- end -->
In the baseline, the starter and basic rate income tax thresholds rise with CPI inflation. Council tax bills rise by about 3.7% in 2027-28, the rise in each bill that the OBR's forecast of Scottish council tax receipts implies.

<!-- if:!outlook -->
The dashboard's [pre-measures forecast](https://www.policyengine.org/uk/budgets/scottish-2027-28?tab=outlook) shows incomes and poverty in Scotland under the baseline, before any measure.

<!-- end -->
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

**Table {{tab#deciles}}: Average change in household net income by Scottish income decile, {{first}} (£ a year)**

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
### Relative poverty

{{prose?:poverty|one to three sentences on poverty, for all people and for children}}

{{block:figure_poverty}}

<!-- end -->
<!-- if:poverty_all -->
**Table {{tab#poverty_all}}: People in relative poverty in Scotland, all measures together**

{{block:table_poverty_all}}

<!-- end -->
<!-- if:poverty_children -->
**Table {{tab#poverty_children}}: Children in relative poverty in Scotland, all measures together**

{{block:table_poverty_children}}

<!-- end -->
<!-- if:poverty -->
A person is in relative poverty when their household's income is below 60% of the UK median in the same year. Changes in the number of people are to the nearest 100. Figures may not subtract exactly because of rounding. Scotland's statutory child poverty targets also use absolute poverty, low income with material deprivation and persistent poverty, which this briefing does not estimate.

<!-- end -->
<!-- if:gini -->
### Inequality

The Gini coefficient of household income in Scotland changes by {{gini:bhc:first}} before housing costs and by {{gini:ahc:first}} after housing costs in {{first}}. {{prose?:gini|one sentence on later years, or delete}}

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

Council figures come from a separate local-area dataset, which reweights the Scottish sample to each council, so they do not add up to the Scotland-wide figures exactly. Differences between councils come out narrower than in official figures. {{prose?:councils_tax|if a council tax measure is shown: it follows the council tax bills households report in the survey, not each council's rates; otherwise delete}}

<!-- end -->
<!-- if:council_sum -->
The sum adds up the effects of the measures run one at a time. We do not run the measures together by council, so it leaves out how they interact. It is withheld where any of its parts is withheld.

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

**Table {{tab#households}}: Net income of example households, {{first}} (£ a year)**

{{block:table_households}}

These are constructed households, not households in the survey. Each claims every benefit it is eligible for, and net income is after council tax, from Scotland's average Band D charge and the household's band. {{prose?:households|one or two sentences, or delete}}
<!-- end -->
<!-- if:landlord -->
The landlord's rental profit is after allowable expenses, with no mortgage interest, and the rest-of-UK schedule taxes it at 24%, 44% and 49%.
<!-- end -->

## Measure by measure

<!-- if:companions -->
{{block:companions}}

<!-- end -->
{{block:paragraphs_measures}}

<!-- if:costings -->
## How our estimates compare with the official costings

We compare each measure with the Scottish Fiscal Commission's costing. {{prose:official_source|a sentence linking the Commission's December 2026 publication}} Our estimates are static. Where the costing is static, we compare ours with it, and show the Commission's figure after behaviour beside it where we have one. Where the costing is a figure after behaviour, we compare ours with that, and the difference includes the behaviour ours leaves out.

**Table {{tab#official}}: PolicyEngine and Scottish Fiscal Commission costings by measure (£ million)**

{{block:table_official}}

A negative number is a cost. A cell reads "not available" where our record of the costings has no figure on that basis.

Why each differs:

{{block:bullets_gaps}}

<!-- end -->
<!-- if:outlook -->
## The outlook under current law

Our baseline projects incomes in Scotland under current law, on the OBR's October 2026 forecast, before any measure in the statement.

{{block:figure_outlook}}

**Table {{tab#outlook_income}}: Median income in Scotland under current law**

{{block:table_outlook_income}}

**Table {{tab#outlook_poverty}}: Relative poverty in Scotland under current law**

{{block:table_outlook_poverty}}

Median income is equivalised household net income, in {{price_base}} prices. Incomes in 2026-27 exclude the £100 credit on council tax accounts. {{prose?:outlook|one or two sentences on the path, or delete}}

<!-- end -->
## Measures outside our estimates

<!-- if:unmodelled -->
**Table {{tab#unmodelled}}: Measures we don't model**

{{block:table_unmodelled}}

<!-- end -->
Our baseline leaves out some current Scottish payments, which the model has no variables for: Child Winter Heating Payment, Winter Heating Payment, Best Start Grant and Best Start Foods, Young Carer Grant, Job Start Payment and Carer Additional Person Payment. It leaves out council tax Bands I and J, which apply from April 2028 to homes worth over £1 million. It also leaves out the £100 credit on council tax accounts [announced on 30 November 2026](https://www.gov.scot/news/support-with-energy-costs-2/) (on our dashboard, the Household Energy Payment, a council tax rebate), which falls in 2026-27, before the Budget's years.

## Limitations

These results:

- hold behaviour fixed: people work, earn, save and spend as they would without the measures;
- cover only the measures in Table {{tab:measures}}, and no spending other than cash payments to households;
<!-- if:!poverty -->
- give no poverty figures, as too many of them rest on too few survey households to show;
<!-- end -->
- rest on a baseline without the payments listed above, so the baseline incomes of some low-income families run below their actual incomes;
- treat Adult Disability Payment as Personal Independence Payment, and are not calibrated to Social Security Scotland's caseloads for Adult Disability Payment and Carer Support Payment;
- {{prose:cap_mitigation|the baseline's benefit cap mitigation as decided for the final run, from METHOD, Baseline}};
- {{prose?:under_one_premium|the start date the baseline gives the under-one premium, from METHOD, Baseline, or delete if the statement sets it}};
- {{prose?:limits|further limits that apply to the published measures, from their caveats, or delete}};
- use the council tax bill each survey household reports, and cover main homes only.

## Methodology

Our estimates come from PolicyEngine's [Scottish Budget 2027-28 dashboard](https://www.policyengine.org/uk/budgets/scottish-2027-28): {{label}}. The data are [Microcosm UK](https://www.policyengine.org/uk/model/data), built from 2024-25 survey data and projected to each year. Prices and earnings follow the Office for Budget Responsibility's [October 2026 Economic and fiscal outlook](https://obr.uk/efo/economic-and-fiscal-outlook-october-2026/) in every simulation, with and without the measures; the Scottish Fiscal Commission's costings rest on its own December 2026 forecast.

- **Static.** Each estimate holds behaviour fixed.
- **Years.** Each figure is for a fiscal year, April to March, from {{first}} to {{last}}, in cash terms unless we say otherwise. A change that stops early returns to current law afterwards.
<!-- if:baseline -->
- **Baseline.** Current law and the decisions in Table {{tab:baseline}}.
<!-- end -->
<!-- if:!baseline -->
- **Baseline.** Current law.
<!-- end -->
- **Net income.** Market income plus benefits, less taxes (council tax among them) and pension contributions, each as policyengine-uk counts it.
- **Withheld figures.** We withhold a figure that rests on fewer than {{floor}} survey households. Where the parts of one run add up to a total, as a measure's deciles add up to its cost, we withhold other parts with it, so that the total less the parts shown does not give it back. The tables read "withheld" in its place, and a chart has no bar there and says so.

Every PolicyEngine figure in this briefing comes from the dashboard's published results (SHA-256 starting {{sha}}). Every official costing comes from the Scottish Budget 2027-28 documents or the Scottish Fiscal Commission's December 2026 publication, linked above.

{{prose?:funding|funding line, if any}}
