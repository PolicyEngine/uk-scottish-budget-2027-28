import SectionHeading from "../components/SectionHeading";
import RukSharesCard from "../components/ruk/RukSharesCard";
import IncomeTaxCurveCards from "../components/ruk/IncomeTaxCurveCards";
import { PackageDownloads } from "../utils/downloadContext";
import { budgetYearOf } from "../utils/displayYears";

/**
 * Scotland and the rest of the UK: the Scottish template's comparison of
 * Scottish income tax with the rest-of-UK schedule, with no Autumn Budget
 * equivalent, laid out as an Autumn Budget sub-tab. Taxpayers paying less
 * or more (results.json scotland_vs_rest_of_uk, the band's year), then
 * income tax by income in the Budget year, for several household types
 * (income_tax_curves; income_tax_curve is the single adult's). Both come
 * from runs of every measure together, so they do not follow the policy
 * selection; both are shown once the model has run.
 */
export default function ScotlandRukView({ data, year, years }) {
  const budgetYearLabel = (budgetYearOf(data.meta) ?? years[0]).label;
  return (
    <div className="results-container" data-testid="ruk-view">
      <SectionHeading
        id="scotland-and-rest-of-uk"
        icon="scale"
        title="Scotland and the rest of the UK"
        subtitle="How income tax for Scottish taxpayers compares with the rest-of-UK schedule, under current law and with every measure."
      />
      <section className="report-section charts-grid">
        <PackageDownloads>
          <RukSharesCard rows={data.scotland_vs_rest_of_uk ?? []} year={year} />
        </PackageDownloads>
      </section>
      <SectionHeading
        id="income-tax-by-earnings"
        icon="briefcase"
        title="Income tax by income"
        subtitle={`Income tax at each level of income in ${budgetYearLabel}, in Scotland and on the rest-of-UK schedule.`}
      />
      <section className="report-section">
        <PackageDownloads households>
          <IncomeTaxCurveCards rows={data.income_tax_curve ?? []} curves={data.income_tax_curves ?? []} yearLabel={budgetYearLabel} />
        </PackageDownloads>
      </section>
    </div>
  );
}
