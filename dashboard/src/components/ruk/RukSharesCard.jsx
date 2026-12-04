import ChartCard from "../ChartCard";
import NotAvailable from "../NotAvailable";
import ShareRows from "../households/ShareRows";
import { METHOD_ANCHORS } from "../methodology/anchors";
import { CHART_COLOURS } from "../../utils/chartTheme";
import { buildChartCsv, fiscalYear } from "../../utils/chartCsv";
import { formatShare } from "../../utils/format";
import "./RukSharesCard.css";

export const RUK_OUTCOMES = [
  { key: "share_paying_less", label: "Pay less in Scotland", shortLabel: "Pay less", color: CHART_COLOURS.gain },
  { key: "share_same", label: "About the same", shortLabel: "Same", color: CHART_COLOURS.noChange },
  { key: "share_paying_more", label: "Pay more in Scotland", shortLabel: "Pay more", color: CHART_COLOURS.loss },
];

// Each row compares the two sides' income tax: which Scottish rules it uses is
// said under its name, as the rest of the UK's are the same in both
const SCENARIOS = [
  { value: "current_law", label: "Current law", side: "Scotland's rules before the Budget" },
  { value: "with_measures", label: "With the measures", side: "Scotland's rules with every measure" },
];

const INFO = {
  shows:
    "Of everyone in Scotland who pays income tax, the shares who pay less, about the same and more than they would on the same income in England, Wales or Northern Ireland: first under current law, then with every measure.",
  how: [
    "Each taxpayer's income tax for the year is worked out twice on the same income: on Scotland's rates and bands, and on those of England, Wales and Northern Ireland. The two bills are compared. About the same: within £1 a year.",
    "The rest-of-UK rules are current law in both rows, so the difference between the rows is what the measures change.",
    "Only income tax is compared: National Insurance is the same across the UK, and benefits and council tax are left out.",
  ],
  definitions: [{ ref: "withheld" }],
  method: { anchor: METHOD_ANCHORS.restOfUk, label: "Scotland and the rest of the UK" },
};

/** The year's rows of results.json's scotland_vs_rest_of_uk, current law first. */
export function rukRows(rows, year) {
  return SCENARIOS.map(({ value, label, side }) => {
    const row = rows.find((r) => r.year === year && r.scenario === value);
    if (!row) return null;
    const withheld = Boolean(row.withheld) || row.share_paying_less == null || row.share_paying_more == null;
    return {
      id: value,
      name: label,
      side,
      withheld,
      row: withheld
        ? null
        : { ...row, share_same: Math.max(0, 1 - row.share_paying_less - row.share_paying_more) },
    };
  }).filter(Boolean);
}

/**
 * The card's sentence: how many pay less and more with the measures, and
 * under current law beside it. Null when the measures' row is missing or
 * withheld, so a withheld share is never put into words.
 */
export function rukSentence(rows) {
  const shown = (id) => rows.find((r) => r.id === id && !r.withheld)?.row ?? null;
  const after = shown("with_measures");
  if (!after) return null;
  const before = shown("current_law");
  const was = (key) => (before ? ` (${formatShare(before[key])} under current law)` : "");
  return `With the measures, ${formatShare(after.share_paying_less)} of Scottish income taxpayers pay less income tax than they would on the same income in the rest of the UK${was("share_paying_less")}, and ${formatShare(after.share_paying_more)} pay more${was("share_paying_more")}.`;
}

export function rukCsv(rows, year) {
  return buildChartCsv({
    title: `Scottish income taxpayers' income tax compared with the rest-of-UK schedule on the same income, ${fiscalYear(year)}`,
    units: "share of Scottish income taxpayers (0 to 1)",
    columns: [
      { key: "scenario", label: "Scenario" },
      ...RUK_OUTCOMES.map((o) => ({ key: o.key, label: o.label, decimals: 4 })),
    ],
    rows: rows.map((r) => ({
      scenario: r.name,
      ...Object.fromEntries(RUK_OUTCOMES.map((o) => [o.key, r.withheld ? "withheld" : r.row[o.key]])),
    })),
  });
}

// The Scottish Government's own figure for 2027-28, beside ours (Vahid's review of #65)
export const OFFICIAL_SHARE = {
  year: 2027,
  text: "Over 52% of Scottish taxpayers pay less than they would elsewhere in the UK, and over 54% after deductions such as pension contributions.",
  source: "Scottish Budget 2027-28, chapter 2, and the Scottish Government's technical factsheet",
  href: "https://www.gov.scot/publications/scottish-budget-2027-to-2028/pages/2/",
};

/** What is compared with what, above the bars: the question a share alone does not answer. */
function Comparison({ yearLabel, year }) {
  return (
    <dl className="ruk-compare">
      <div className="ruk-compare-item">
        <dt>Who</dt>
        <dd>Everyone in Scotland who pays income tax in {yearLabel}.</dd>
      </div>
      <div className="ruk-compare-item">
        <dt>What we compare</dt>
        <dd>Their income tax on Scotland&apos;s rates and bands, with the tax on the same income in England, Wales or Northern Ireland.</dd>
      </div>
      <div className="ruk-compare-item">
        <dt>The two rows</dt>
        <dd>Scotland&apos;s rules before the Budget, then with every measure. The rest-of-UK rules are the same in both.</dd>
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
 * Scottish income taxpayers compared with the rest of the UK: the shares
 * paying less, about the same or more than on the rest-of-UK schedule,
 * under current law and with the measures, for the band's year. The
 * Scottish template's table as the Autumn Budget dashboard's share rows,
 * with what is compared said above them.
 */
export default function RukSharesCard({ rows = [], year }) {
  const shown = rukRows(rows, year.year);
  return (
    <ChartCard
      icon="scale"
      title={`Who pays less or more income tax than in the rest of the UK, ${year.label}`}
      description={rukSentence(shown) ?? "Scottish income taxpayers by whether they pay less, about the same or more income tax than they would on the same income in the rest of the UK."}
      download={shown.length ? { name: `scotland-and-rest-of-uk-${year.year}`, csv: () => rukCsv(shown, year.year), image: false } : null}
      downloadDisabledReason="Nothing to download until the model has run"
      info={shown.length ? { info: INFO } : null}
      testId="ruk-card"
    >
      {shown.length ? (
        <>
          <Comparison yearLabel={year.label} year={year.year} />
          <ShareRows
            outcomes={RUK_OUTCOMES}
            rows={shown.map(({ side, ...row }) => ({
              ...row,
              label: (
                <span className="ruk-row-name">
                  {row.name}
                  <span className="ruk-row-side">{side}</span>
                </span>
              ),
            }))}
            focus="with_measures"
            ariaLabel={`Scottish income taxpayers' income tax compared with the rest of the UK, ${year.label}`}
            testId="ruk-rows"
          />
        </>
      ) : (
        <NotAvailable kind="pending" height={160} />
      )}
    </ChartCard>
  );
}
