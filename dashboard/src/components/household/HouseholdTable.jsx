import { useRef } from "react";
import ChartCard from "../ChartCard";
import { buildChartCsv } from "../../utils/chartCsv";
import { HOUSEHOLD_COLUMNS, figureText, householdCsvRows, isWord } from "./householdFigures";

/**
 * Every example household in one table, as the template had them: net
 * income under current law and with the measures, the change, and the
 * same household on the rest-of-UK income tax schedule, £ a year. In the
 * card markup of
 * the Autumn Budget dashboard (ChartCard), with its download menu: the
 * table as CSV (a placeholder or withheld figure written as that word,
 * never a blank), or as an image.
 *
 * @param {Object} props
 * @param {Array<Object>} props.households - results.json households[]
 * @param {Array<Object>} props.measures - The measures the examples include (calculatorMeasures)
 * @param {boolean} props.placeholder - meta.placeholder
 * @param {string} props.yearLabel
 */
export default function HouseholdTable({ households, measures, placeholder, yearLabel }) {
  const tableRef = useRef(null);
  const title = `Every example household, ${yearLabel}`;
  const download = {
    chartRef: tableRef,
    name: "example-households",
    csv: () =>
      buildChartCsv({
        title,
        units: "£ a year",
        columns: [
          { key: "household", label: "Household" },
          ...HOUSEHOLD_COLUMNS.map((column) => ({ key: column.key, label: column.label, decimals: 0 })),
        ],
        rows: householdCsvRows(households, placeholder),
      }),
  };
  return (
    <ChartCard
      icon="list"
      title={title}
      description={
        <>
          £ a year. With the measures in force in {yearLabel}:{" "}
          {measures.length ? measures.map((m) => m.name).join("; ") : "none yet"}.
        </>
      }
      download={download}
      chartRef={tableRef}
      testId="household-table-card"
    >
      <p className="household-table-hint">Scroll sideways to see every column.</p>
      <div className="household-table-scroll" role="region" aria-label={title} tabIndex={0}>
        <table className="data-table compact household-table" data-testid="household-table">
          <thead>
            <tr>
              <th scope="col">Household</th>
              {HOUSEHOLD_COLUMNS.map((column) => (
                <th key={column.key} scope="col">
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {households.map((household) => (
              <tr key={household.id}>
                <th scope="row">{household.label}</th>
                {HOUSEHOLD_COLUMNS.map((column) => {
                  const value = household[column.key];
                  return (
                    <td key={column.key} className={isWord(value, placeholder) ? "household-table-word" : undefined}>
                      {figureText(value, { placeholder, change: column.change })}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ChartCard>
  );
}
