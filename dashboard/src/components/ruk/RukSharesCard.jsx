import { useState } from "react";
import ChartCard from "../ChartCard";
import ControlBar from "../ControlBar";
import NotAvailable from "../NotAvailable";
import ShareRows from "../households/ShareRows";
import { METHOD_ANCHORS } from "../methodology/anchors";
import { CHART_COLOURS } from "../../utils/chartTheme";
import { buildChartCsv, fiscalYear } from "../../utils/chartCsv";
import { formatShare } from "../../utils/format";
import "./RukSharesCard.css";

export const RUK_OUTCOMES = [
  { key: "better_off_share", label: "Better off in Scotland", shortLabel: "Better off", color: CHART_COLOURS.gain },
  { key: "same_share", label: "About the same", shortLabel: "Same", color: CHART_COLOURS.noChange },
  { key: "worse_off_share", label: "Worse off in Scotland", shortLabel: "Worse off", color: CHART_COLOURS.loss },
];

// Each row compares the two sides' net income: which Scottish rules it uses is
// said under its name, as the rest of the UK's are the same in both
const SCENARIOS = [
  { value: "current_law", label: "Current law", side: "Scotland's rules before the Budget" },
  { value: "with_measures", label: "With the measures", side: "Scotland's rules with every measure" },
];
const ALL = "all";
const TENTHS = Array.from({ length: 10 }, (_, i) => String(i + 1));
const ORDINAL = ["Lowest", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "Highest"];

export const LEFT_OUT =
  "Council tax and Council Tax Reduction are left out of both sides: the model has the household's Scottish bill, not what its home would pay elsewhere, and no Council Tax Reduction scheme for working-age households in most of England. So are England's funded childcare, student support and Healthy Start vouchers, whose Scottish counterparts it does not model.";

const INFO = {
  shows:
    "Of everyone in Scotland, the shares living in households better off, about the same and worse off than they would be under the rest of the UK's rules on the same incomes: under Scotland's rules before the Budget, and with every measure. By tenth of income, the same with the measures, for each tenth.",
  how: [
    "Each household's net income for the year is worked out twice for the same people and incomes: under Scotland's taxes and benefits, and under England's, which most of the rest of the UK lives under. About the same: within £1 a year.",
    "What differs: income tax, the Scottish Child Payment and Scotland's other benefits (Carer Support Payment and the Scottish Carer Supplement, the Pension Age Winter Heating Payment, the energy payments), and the means-tested benefits that follow them.",
    LEFT_OUT,
    "The rest of the UK's rules are current law in both rows, so the difference between the rows is what the measures change.",
    "Tenths of income: people ranked by their household's net income under current law, adjusted for its size, as the Budget's tenths are.",
  ],
  definitions: [{ ref: "withheld" }],
  method: { anchor: METHOD_ANCHORS.restOfUk, label: "Scotland and the rest of the UK" },
};

const withSame = (row) => ({ ...row, same_share: Math.max(0, 1 - row.better_off_share - row.worse_off_share) });
const isWithheld = (row) => Boolean(row.withheld) || row.better_off_share == null || row.worse_off_share == null;

/** The year's Scotland-wide rows of results.json's ruk_better_off, current law first. */
export function rukRows(rows, year) {
  return SCENARIOS.map(({ value, label, side }) => {
    const row = rows.find((r) => r.year === year && r.scenario === value && (r.group ?? ALL) === ALL);
    if (!row) return null;
    const withheld = isWithheld(row);
    return { id: value, name: label, side, withheld, row: withheld ? null : withSame(row) };
  }).filter(Boolean);
}

/** The year's rows for each tenth of income, with the measures. */
export function tenthRows(rows, year) {
  return TENTHS.map((group, i) => {
    const row = rows.find((r) => r.year === year && r.scenario === "with_measures" && r.group === group);
    if (!row) return null;
    const withheld = isWithheld(row);
    return { id: group, name: `${ORDINAL[i]} tenth`, withheld, row: withheld ? null : withSame(row) };
  }).filter(Boolean);
}

const poundsAYear = (value) => `£${Math.round(Math.abs(value)).toLocaleString("en-GB")} a year`;

/**
 * The card's sentence: how many are better and worse off with the measures,
 * under current law beside it, and the average difference. Null when the
 * measures' row is missing or withheld, so a withheld share is never put
 * into words.
 */
export function rukSentence(rows) {
  const shown = (id) => rows.find((r) => r.id === id && !r.withheld)?.row ?? null;
  const after = shown("with_measures");
  if (!after) return null;
  const before = shown("current_law");
  const was = (key) => (before ? ` (${formatShare(before[key])} under current law)` : "");
  const average = after.avg_difference_gbp;
  const mean = Number.isFinite(average) && Math.round(average) !== 0
    ? ` On average a household has ${poundsAYear(average)} ${average > 0 ? "more" : "less"} in Scotland.`
    : "";
  return `With the measures, ${formatShare(after.better_off_share)} of people in Scotland live in households better off than under the rest of the UK's rules${was("better_off_share")}, and ${formatShare(after.worse_off_share)} in households worse off${was("worse_off_share")}.${mean}`;
}

export function rukCsv(rows, year) {
  return buildChartCsv({
    title: `People in Scotland better or worse off than under the rest of the UK's rules, ${fiscalYear(year)}`,
    units: "share of people in Scotland (0 to 1); £ a year a household; per cent of net income under the rest of the UK's rules",
    columns: [
      { key: "scenario", label: "Scenario" },
      { key: "group", label: "People" },
      ...RUK_OUTCOMES.map((o) => ({ key: o.key, label: o.label, decimals: 4 })),
      { key: "avg_difference_gbp", label: "Average difference a household (£ a year)", decimals: 2 },
      { key: "pct_difference", label: "Difference (% of net income)", decimals: 3 },
    ],
    rows: rows.map((r) => ({
      scenario: r.scenarioLabel ?? r.name,
      group: r.groupLabel ?? "Everyone in Scotland",
      ...Object.fromEntries(
        [...RUK_OUTCOMES.map((o) => o.key), "avg_difference_gbp", "pct_difference"].map((key) => [key, r.withheld ? "withheld" : r.row[key]]),
      ),
    })),
  });
}

// The Scottish Government's own figure for 2027-28, on income tax alone (Vahid's review of #65)
export const OFFICIAL_SHARE = {
  year: 2027,
  text: "It compares income tax alone: over 52% of Scottish taxpayers pay less than they would elsewhere in the UK, and over 54% after deductions such as pension contributions.",
  source: "Scottish Budget 2027-28, chapter 2, and the Scottish Government's technical factsheet",
  href: "https://www.gov.scot/publications/scottish-budget-2027-to-2028/pages/2/",
};

/** What is compared with what, above the bars: the question a share alone does not answer. */
function Comparison({ yearLabel, year }) {
  return (
    <dl className="ruk-compare">
      <div className="ruk-compare-item">
        <dt>Who</dt>
        <dd>Everyone in Scotland in {yearLabel}, by the household they live in.</dd>
      </div>
      <div className="ruk-compare-item">
        <dt>What we compare</dt>
        <dd>
          Their household&apos;s net income under Scotland&apos;s taxes and benefits, and under the rest of the UK&apos;s on the same incomes.
          Council tax and Council Tax Reduction are left out of both.
        </dd>
      </div>
      <div className="ruk-compare-item">
        <dt>The two rows</dt>
        <dd>Scotland&apos;s rules before the Budget, then with every measure. The rest of the UK&apos;s rules are the same in both.</dd>
      </div>
      {year === OFFICIAL_SHARE.year && (
        <div className="ruk-compare-item" data-testid="ruk-official">
          <dt>The Scottish Government</dt>
          <dd>
            {OFFICIAL_SHARE.text}{" "}
            <a href={OFFICIAL_SHARE.href} target="_blank" rel="noopener noreferrer">
              {OFFICIAL_SHARE.source}
              <span className="policy-sr-only"> (opens in a new tab)</span>
            </a>
            .
          </dd>
        </div>
      )}
    </dl>
  );
}

/**
 * People in Scotland better or worse off than under the rest of the UK's
 * rules, on net income: the shares better off, about the same and worse
 * off, under current law and with the measures, for the band's year
 * (results.json ruk_better_off), or with the measures by tenth of income.
 * What is compared is said above the bars. Shown once the model has run.
 */
export default function RukSharesCard({ rows = [], year }) {
  const [view, setView] = useState(ALL);
  const scotland = rukRows(rows, year.year);
  const tenths = tenthRows(rows, year.year);
  const byTenth = view !== ALL && tenths.length > 0;
  const title = `Who is better or worse off than in the rest of the UK, ${year.label}`;
  const csvRows = [
    ...scotland.map((r) => ({ ...r, scenarioLabel: r.name })),
    ...tenths.map((r) => ({ ...r, scenarioLabel: "With the measures", groupLabel: r.name })),
  ];
  return (
    <ChartCard
      icon="scale"
      title={title}
      description={
        rukSentence(scotland) ??
        "People in Scotland by whether their household is better off, about the same or worse off than it would be under the rest of the UK's rules."
      }
      controls={
        tenths.length > 0 ? (
          <ControlBar
            name={title}
            options={[
              {
                label: "People",
                value: view,
                onChange: setView,
                options: [
                  { value: ALL, label: "Everyone in Scotland" },
                  { value: "tenths", label: "By tenth of income" },
                ],
              },
            ]}
          />
        ) : null
      }
      download={scotland.length ? { name: `scotland-and-rest-of-uk-${year.year}`, csv: () => rukCsv(csvRows, year.year), image: false } : null}
      downloadDisabledReason="Nothing to download until the model has run"
      info={scotland.length ? { info: INFO } : null}
      testId="ruk-card"
    >
      {scotland.length ? (
        <>
          <Comparison yearLabel={year.label} year={year.year} />
          {byTenth ? (
            <ShareRows
              outcomes={RUK_OUTCOMES}
              rows={tenths}
              ariaLabel={`People better or worse off than in the rest of the UK with the measures, by tenth of income, ${year.label}`}
              testId="ruk-tenths"
            />
          ) : (
            <ShareRows
              outcomes={RUK_OUTCOMES}
              rows={scotland.map(({ side, ...row }) => ({
                ...row,
                label: (
                  <span className="ruk-row-name">
                    {row.name}
                    <span className="ruk-row-side">{side}</span>
                  </span>
                ),
              }))}
              focus="with_measures"
              ariaLabel={`People in Scotland better or worse off than in the rest of the UK, ${year.label}`}
              testId="ruk-rows"
            />
          )}
        </>
      ) : (
        <NotAvailable kind="pending" height={160} />
      )}
    </ChartCard>
  );
}
