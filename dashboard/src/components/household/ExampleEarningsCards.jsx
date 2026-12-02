import { CurveCard } from "../ruk/IncomeTaxCurveCards";
import { BEFORE_DASH, CHART_COLOURS } from "../../utils/chartTheme";
import { earningsCsv, earningsRows } from "./exampleDetail";

const pounds = (value) => `£${Math.round(Math.abs(value)).toLocaleString("en-GB")}`;

const NET_SERIES = [
  { key: "baseline", label: "Current law", colour: CHART_COLOURS.before, dash: BEFORE_DASH },
  { key: "reform", label: "With the measures", colour: CHART_COLOURS.after },
];

const CHANGE_SERIES = [{ key: "change", label: "Change with the measures", colour: CHART_COLOURS.after }];

const HOW = [
  "The household is run through the model at each £5,000 of the first adult's pay before tax, under current law and with the measures.",
  "Net income is what the household has left after taxes, benefits and council tax.",
];
const CAVEATS = [
  "Only the first adult's pay changes. Everything else about the household stays as described, including any payment the example sets as a fixed amount.",
];

export const NET_TITLE = "Net income across earnings";
export const CHANGE_TITLE = "Change in net income across earnings";
export const NET_DESCRIPTION = "The household's net income under current law and with the measures, as the first adult's pay varies.";
export const CHANGE_DESCRIPTION = "What the measures add to or take from the household's net income, as the first adult's pay varies.";

/**
 * An example household across earnings, as two of the income tax curve's
 * line cards (ruk/IncomeTaxCurveCards.jsx CurveCard): net income under
 * current law and with the measures, and the change between them, at each
 * level of the first adult's earnings. From the row's `earnings_curve`
 * (results.json households[]), computed with the example by
 * src/scottish_budget/household_examples.py.
 *
 * @param {Object} props
 * @param {Object} props.household - The example's row, with a readable `earnings_curve`
 * @param {string} props.yearLabel
 */
export default function ExampleEarningsCards({ household, yearLabel }) {
  const data = earningsRows(household.earnings_curve);
  const csv = () => earningsCsv(data, household.label, yearLabel);
  return (
    <>
      <CurveCard
        icon="trend"
        title={`${NET_TITLE}, ${yearLabel}`}
        description={NET_DESCRIPTION}
        data={data}
        series={NET_SERIES}
        yFormat={pounds}
        unit="Net income (£ a year)"
        info={{
          shows: "The household's net income in a year, at each level of the first adult's earnings from nothing to £150,000.",
          how: HOW,
          caveats: CAVEATS,
        }}
        csv={csv}
        name={`${household.id}-net-income-across-earnings-${yearLabel}`}
        testId="household-earnings-net"
      />
      <CurveCard
        icon="coins"
        title={`${CHANGE_TITLE}, ${yearLabel}`}
        description={CHANGE_DESCRIPTION}
        data={data}
        series={CHANGE_SERIES}
        yFormat={pounds}
        unit="Change (£ a year)"
        info={{
          shows: "Net income with the measures less net income under current law, at each level of the first adult's earnings: above zero, the household is better off.",
          how: HOW,
          caveats: CAVEATS,
        }}
        signed
        csv={csv}
        name={`${household.id}-change-across-earnings-${yearLabel}`}
        testId="household-earnings-change"
      />
    </>
  );
}
