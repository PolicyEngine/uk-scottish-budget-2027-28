<!-- The sentences people write. Put the text under its heading; leave it
empty to keep the marker (or, where optional, to leave the sentence out).
Figures come from tokens: {{cost_phrase:MEASURE:2027}} and
{{official_phrase:MEASURE:2027}} say whether it is a cost or a yield, and the
year; {{cost:MEASURE:2027}} and {{official:MEASURE:2027}} are the amount of a
cost and stop on a yield. Also {{decile:MEASURE:2027:1}},
{{poverty:package:all:ahc:2027:reform_rate}} (or children),
{{winners:2027:gain_share}}, {{gini:ahc:2027}} and {{household:ID:change}}.
`first` stands for the first year: {{cost:MEASURE:first}}. The Commission's
figures name their basis.
A figure a document states, such as a rate the Budget sets, goes in
{{given:£40 a week}} beside its source, and the render lists it to check. Any
other typed figure, and a note to self, stops the render.
A token whose figure is withheld or not available stops the render: reword
the sentence.
Also, for each measure id: measure.ID (what it changes), note.ID and gap.ID
(optional), and reason.ID for one we don't model that has no reason. -->

## description

<!-- posts.json description: one or two sentences with the headline results -->

## statement

<!-- the statement in one sentence: the household measures, linked to the gov.scot Budget document -->

## key_cost

<!-- sentence on cost in the first and the last year -->

## key_incomes

<!-- Optional. sentence on incomes by decile, measure by measure, or delete -->

## calculator

<!-- Optional. if the calculator is live: a sentence saying readers can calculate the effect on their own household; otherwise delete -->

Its [household calculator](https://www.policyengine.org/uk/budgets/scottish-2027-28?tab=household)
shows the effect on your own household.

## sources

<!-- gov.scot Scottish Budget 2027-28, linked; Scottish Fiscal Commission, linked -->

## cost

<!-- Optional. one to three sentences on cost by measure and year -->

## deciles

<!-- Optional. one to three sentences on deciles; explain any decile that moves the other way to the rest -->

## winners

<!-- Optional. one or two sentences on who gains and loses, and which measure accounts for it -->

## poverty

<!-- Optional. one to three sentences on poverty, for all people and for children -->

## gini

<!-- Optional. one sentence on later years, or delete -->

## bands

<!-- Optional. one sentence, or delete -->

## councils

<!-- Optional. optional section: --councils includes it once the council check and its disclosure check are signed off; one or two sentences, or delete -->

## councils_tax

<!-- Optional. if a council tax measure is shown: it follows the council tax bills households report in the survey, not each council's rates; otherwise delete -->

## households

<!-- Optional. one or two sentences, or delete -->

## official_source

<!-- a sentence linking the Commission's December 2026 publication -->

## outlook

<!-- Optional. one or two sentences on the path, or delete -->

## cap_mitigation

<!-- the baseline's benefit cap mitigation as decided for the final run, from METHOD, Baseline -->

assume, in the baseline from 2024-25, that a Discretionary Housing Payment
makes up {{given:27%}} of each eligible capped family's benefit cap reduction,
or of the rent it still has to meet if that is lower: the share at which the
modelled cost in 2025-26 matches the
[{{given:£5.4 million}} councils spent](https://www.gov.scot/publications/discretionary-housing-payments-in-scotland-1-april-2025-to-31-march-2026/pages/expenditure-compared-to-estimated-funding-required-for-2025-26/).
It is a share of the payment, not of the families, so figures for capped
families are approximate

## under_one_premium

<!-- Optional. the start date the baseline gives the under-one premium, from METHOD, Baseline, or delete if the statement sets it -->

assume the Scottish Child Payment premium for children under one, which has no
start date yet, is paid for half of 2027-28, the timing the Scottish Fiscal
Commission's costing of it implies, and in full in each later year

## limits

<!-- Optional. further limits that apply to the published measures, from their caveats, or delete -->

## funding

<!-- Optional. funding line, if any -->

<!-- Caveats that go with a measure, if it is in the results. -->

## note.scottish_property_income_rates

This estimate is indicative: Scottish property income rests on few survey
households and is not calibrated to a Scottish total, so it could be too high.

## note.lbtt_ads_increase

This estimate is indicative: the survey holds few purchases that pay the
supplement, and the modelled revenue is below Revenue Scotland's, so it may be
too low.

## note.young_parent_top_up

This estimate is indicative: it rests on very few survey households, so small
figures are not precise.
