import SectionHeading from "../components/SectionHeading";
import RukSharesCard from "../components/ruk/RukSharesCard";
import IncomeTaxCurveCards from "../components/ruk/IncomeTaxCurveCards";
import { PackageDownloads } from "../utils/downloadContext";

/**
 * Scotland and the rest of the UK, on net income: each Scottish household
 * as it is, and as it would be under the rest of the UK's rules (England's)
 * on the same incomes, with council tax and Council Tax Reduction left out
 * of both sides (the model has no Council Tax Reduction for most of
 * England). People better or worse off (results.json ruk_better_off), then
 * household types by income in the band's year: the difference and the
 * marginal effective tax rates (income_tax_curves), with how many people
 * have each income under them (ruk_income_histogram). All come from runs of
 * every measure together, so they do not follow the policy selection; each
 * is shown once the model has run.
 */
export default function ScotlandRukView({ data, year }) {
  return (
    <div className="results-container" data-testid="ruk-view">
      <SectionHeading
        id="scotland-and-rest-of-uk"
        icon="scale"
        title="Scotland and the rest of the UK"
        subtitle="Who is better or worse off in Scotland than under the rest of the UK's rules on the same incomes, under current law and with every measure."
      />
      <section className="report-section charts-grid">
        <PackageDownloads>
          <RukSharesCard rows={data.ruk_better_off ?? []} year={year} />
        </PackageDownloads>
      </section>
      <SectionHeading
        id="income-tax-by-earnings"
        icon="briefcase"
        title="Household types by income"
        subtitle={`Net income at each level of income in ${year.label}, in Scotland and under the rest of the UK's rules, and how many people in Scotland have each income.`}
      />
      <section className="report-section">
        <PackageDownloads households>
          <IncomeTaxCurveCards
            rows={data.income_tax_curve ?? []}
            curves={data.income_tax_curves ?? []}
            histogram={data.ruk_income_histogram ?? []}
            year={year}
          />
        </PackageDownloads>
      </section>
    </div>
  );
}
