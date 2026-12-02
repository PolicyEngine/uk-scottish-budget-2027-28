import ChartCard from "../ChartCard";
import NotAvailable from "../NotAvailable";
import ShareRows from "./ShareRows";
import { CHART_COLOURS } from "../../utils/chartTheme";
import { buildChartCsv } from "../../utils/chartCsv";

export const WINNERS_OUTCOMES = [
  { key: "gain_share", label: "Gain", color: CHART_COLOURS.gain },
  { key: "unchanged_share", label: "Little change", color: CHART_COLOURS.noChange },
  { key: "lose_share", label: "Loss", color: CHART_COLOURS.loss },
];

const INFO = {
  shows:
    "The share of people in households in Scotland whose household net income rises or falls by more than £1 a year, with every measure together.",
  how: [
    "One run of every measure together against current law: these shares do not add across measures, so they do not follow the policy selection.",
    "Little change: the rest, whose income moves by £1 a year or less.",
  ],
  definitions: [{ ref: "netIncome" }, { ref: "withheld" }],
};

/** The package's rows of results.json's winners_losers, one per year shown. */
export function winnersRows(rows, years) {
  const own = rows.filter((r) => r.measure_id === undefined || r.measure_id === "package");
  return years
    .map((y) => {
      const row = own.find((r) => r.year === y.year);
      if (!row) return null;
      const withheld = Boolean(row.withheld) || row.gain_share == null || row.lose_share == null;
      return {
        id: String(y.year),
        name: y.label,
        withheld,
        row: withheld ? null : { ...row, unchanged_share: Math.max(0, 1 - row.gain_share - row.lose_share) },
      };
    })
    .filter(Boolean);
}

/** The CSV: each year's shares, "withheld" in every share of a withheld year. */
export function winnersCsv(rows) {
  return buildChartCsv({
    title: "People who gain and lose, all measures together",
    units: "share of people in households in Scotland (0 to 1)",
    columns: [
      { key: "year", label: "Year" },
      ...WINNERS_OUTCOMES.map((o) => ({ key: o.key, label: o.label, decimals: 4 })),
    ],
    rows: rows.map((r) => ({
      year: r.name,
      ...Object.fromEntries(WINNERS_OUTCOMES.map((o) => [o.key, r.withheld ? "withheld" : r.row[o.key]])),
    })),
  });
}

/**
 * Who gains and who loses: the people in households in Scotland better
 * off, little changed or worse off, with every measure together, one row
 * per year (the band's year marked), in the Autumn Budget dashboard's
 * winners and losers rows. Shown once the model has run.
 */
export default function WinnersLosersCard({ rows = [], years, year }) {
  const shown = winnersRows(rows, years);
  const title = "People who gain and lose, all measures together";
  return (
    <ChartCard
      icon="usersRound"
      title={title}
      description="People in households in Scotland better or worse off by more than £1 a year, with every measure together."
      download={shown.length ? { name: "winners-and-losers", csv: () => winnersCsv(shown), image: false } : null}
      downloadDisabledReason="Nothing to download until the model has run"
      info={shown.length ? { info: INFO } : null}
      testId="winners-card"
    >
      {shown.length ? (
        <ShareRows
          outcomes={WINNERS_OUTCOMES}
          rows={shown}
          focus={String(year.year)}
          ariaLabel="People who gain and lose, all measures together, by year"
          testId="winners-rows"
        />
      ) : (
        <NotAvailable kind="pending" height={160} />
      )}
    </ChartCard>
  );
}
