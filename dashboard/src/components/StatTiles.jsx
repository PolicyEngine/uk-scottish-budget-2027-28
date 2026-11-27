import { formatBn, formatCount, formatShare } from "../utils/format";

/** Headline tiles for the selected year: one home per number. */
export default function StatTiles({ measures, year, versus, poverty, placeholder }) {
  const figures = measures.map((m) => m.budgetary_impact?.find((f) => f.year === year.year));
  // A withheld cost is left out of the total, never counted as 0: the total
  // would otherwise give it back by subtraction. A measure with no figure for
  // the year is left out too, so it never adds a silent zero.
  const withheld = figures.filter((f) => f?.withheld).length;
  const counted = figures.map((f) => f?.value_bn).filter((v) => v !== null && v !== undefined);
  const total = counted.length ? counted.reduce((sum, v) => sum + v, 0) : null;
  const excluded = figures.length - counted.length - withheld;
  const less = versus.find((r) => r.year === year.year && r.scenario === "with_measures");
  const child = poverty.find((r) => r.year === year.year && r.basis === "ahc");
  return (
    <div className="grid gap-4 sm:grid-cols-3" data-testid="stat-tiles">
      <div className="metric-card">
        <p className="eyebrow text-slate-500">Net effect on revenue, {year.label}</p>
        <p className="text-2xl font-bold">{total === null ? "–" : formatBn(total)}</p>
        <p className="text-xs text-slate-500">
          Selected measures; negative is a cost.
          {withheld ? ` Leaves out ${withheld} withheld figure${withheld === 1 ? "" : "s"}.` : ""}
          {excluded ? ` ${excluded} without a figure ${excluded === 1 ? "is" : "are"} not included.` : ""}
          {placeholder ? " Placeholder." : ""}
        </p>
      </div>
      <div className="metric-card">
        <p className="eyebrow text-slate-500">Taxpayers paying less than in the rest of the UK</p>
        <p className="text-2xl font-bold">{less ? (less.withheld ? "withheld" : formatShare(less.share_paying_less)) : "–"}</p>
        <p className="text-xs text-slate-500">{less ? "With all measures." : "After the model run."}</p>
      </div>
      <div className="metric-card">
        <p className="eyebrow text-slate-500">Children in poverty, change</p>
        <p className="text-2xl font-bold">{child ? formatCount(child.change_count) : "–"}</p>
        <p className="text-xs text-slate-500">{child ? "After housing costs, all measures." : "After the model run."}</p>
      </div>
    </div>
  );
}
