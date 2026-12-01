import ChartCard from "../ChartCard";
import NotAvailable from "../NotAvailable";
import ShareRows from "../households/ShareRows";
import { CHART_COLOURS } from "../../utils/chartTheme";
import { buildChartCsv, fiscalYear } from "../../utils/chartCsv";

export const RUK_OUTCOMES = [
  { key: "share_paying_less", label: "Pay less", color: CHART_COLOURS.gain },
  { key: "share_same", label: "About the same", color: CHART_COLOURS.noChange },
  { key: "share_paying_more", label: "Pay more", color: CHART_COLOURS.loss },
];

const SCENARIOS = [
  { value: "current_law", label: "Current law" },
  { value: "with_measures", label: "With the measures" },
];

const INFO = {
  shows:
    "Scottish income taxpayers who pay less, about the same or more income tax than they would on the rest-of-UK schedule, under current law and with every measure.",
  how: [
    "Each taxpayer's income tax is worked out twice: on the Scottish schedule and on the rest-of-UK one. About the same: within £1 a year.",
  ],
  definitions: [{ ref: "withheld" }],
};

/** The year's rows of results.json's scotland_vs_rest_of_uk, current law first. */
export function rukRows(rows, year) {
  return SCENARIOS.map(({ value, label }) => {
    const row = rows.find((r) => r.year === year && r.scenario === value);
    if (!row) return null;
    const withheld = Boolean(row.withheld) || row.share_paying_less == null || row.share_paying_more == null;
    return {
      id: value,
      name: label,
      withheld,
      row: withheld
        ? null
        : { ...row, share_same: Math.max(0, 1 - row.share_paying_less - row.share_paying_more) },
    };
  }).filter(Boolean);
}

export function rukCsv(rows, year) {
  return buildChartCsv({
    title: `Scottish income taxpayers' income tax compared with the rest-of-UK schedule, ${fiscalYear(year)}`,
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

/**
 * Scottish income taxpayers compared with the rest of the UK: the shares
 * paying less, about the same or more than on the rest-of-UK schedule,
 * under current law and with the measures, for the band's year. The
 * Scottish template's table as the Autumn Budget dashboard's share rows.
 */
export default function RukSharesCard({ rows = [], year }) {
  const shown = rukRows(rows, year.year);
  return (
    <ChartCard
      icon="scale"
      title={`Taxpayers paying less or more income tax than in the rest of the UK, ${year.label}`}
      description="Scottish income taxpayers by whether they pay less, about the same or more income tax than on the rest-of-UK schedule."
      download={shown.length ? { name: `scotland-and-rest-of-uk-${year.year}`, csv: () => rukCsv(shown, year.year), image: false } : null}
      downloadDisabledReason="Nothing to download until the model has run"
      info={shown.length ? { info: INFO } : null}
      testId="ruk-card"
    >
      {shown.length ? (
        <ShareRows
          outcomes={RUK_OUTCOMES}
          rows={shown}
          focus="with_measures"
          ariaLabel={`Scottish income taxpayers compared with the rest of the UK, ${year.label}`}
          testId="ruk-rows"
        />
      ) : (
        <NotAvailable kind="pending" height={160} />
      )}
    </ChartCard>
  );
}
