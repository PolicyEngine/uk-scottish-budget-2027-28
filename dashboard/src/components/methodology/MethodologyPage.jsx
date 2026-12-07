import { useEffect } from "react";
import {
  Banknote,
  Calculator,
  ChartColumn,
  CircleSlash,
  Compass,
  Database,
  FileDown,
  HeartPulse,
  House,
  Info,
  Map as MapIcon,
  Scale,
  ShieldCheck,
  Sigma,
  TrendingUp,
  Users,
} from "lucide-react";
import SectionHeading from "../SectionHeading";
import { REPO } from "../ReplicationLine";
import { basePath as BASE_PATH } from "../../lib/basePath.json";
import { COUNCILS_PUBLISHED } from "../../lib/publishedViews.mjs";
import FactList from "./FactList";
import MethodGlossary from "./MethodGlossary";
import MethodContents, { revealAnchor } from "./MethodContents";
import { AnchorLink, ExternalLink, SourceLink, Topic } from "./MethodUi";
import ForecastLink from "../ForecastLink";
import { glossaryAnchor } from "./glossary";
import { METHOD_ANCHORS } from "./anchors";
import { heldMeasures, isModelled, whyNotModelled } from "../policies/policyStatus";
import { OPEN_VIEW_EVENT, PolicyLink } from "../../utils/methodLink";
import { calculatorMeasures } from "../../utils/calculatorOnlyMeasures";
import { budgetYearOf } from "../../utils/displayYears";
import { householdApiUrl } from "../household/householdApi";
import "./Methodology.css";

/**
 * The Methodology view's sections, in page order, as on the Autumn Budget
 * 2026 dashboard (components/MethodologyTab.jsx there): its seven, with
 * the Scottish template's Basis and Disclosure as sections of their own.
 * `icon` is for the contents list, `titleIcon` (TitleIcon) for the
 * section's heading. Keep each id: other views link to them.
 */
export const METHOD_SECTIONS = {
  overview: METHOD_ANCHORS.overview,
  data: METHOD_ANCHORS.data,
  basis: METHOD_ANCHORS.basis,
  model: METHOD_ANCHORS.model,
  population: METHOD_ANCHORS.population,
  personal: METHOD_ANCHORS.personal,
  living: METHOD_ANCHORS.living,
  disclosure: METHOD_ANCHORS.disclosure,
  limitations: METHOD_ANCHORS.limitations,
};

export const METHOD_CONTENTS = [
  { id: METHOD_SECTIONS.overview, title: "At a glance", icon: Compass, titleIcon: "compass" },
  { id: METHOD_SECTIONS.data, title: "Data", icon: Database, titleIcon: "database" },
  { id: METHOD_SECTIONS.basis, title: "Basis", icon: Scale, titleIcon: "scale" },
  { id: METHOD_SECTIONS.model, title: "Model and policies", icon: Calculator, titleIcon: "calculator" },
  { id: METHOD_SECTIONS.population, title: "Population impact", icon: ChartColumn, titleIcon: "bars" },
  { id: METHOD_SECTIONS.personal, title: "Household calculator", icon: House, titleIcon: "house" },
  { id: METHOD_SECTIONS.living, title: "Pre-measures forecast", icon: TrendingUp, titleIcon: "trend" },
  { id: METHOD_SECTIONS.disclosure, title: "Disclosure", icon: ShieldCheck, titleIcon: "key" },
  { id: METHOD_SECTIONS.limitations, title: "Limitations", icon: Info, titleIcon: "book" },
];

const SECTION_ICONS = Object.fromEntries(METHOD_CONTENTS.map(({ id, titleIcon }) => [id, titleIcon]));

/** The basis's fields in plain words (results.json meta.basis). */
export const BASIS_LABELS = {
  period: "Period",
  gross_or_net: "Gross or net",
  cash_or_accrued: "Cash or accrued",
  behaviour: "Behaviour",
};

/**
 * Our written report on the Budget. Off until we publish it: with `file`
 * null the page shows nothing of it, no card and no greyed button. To turn
 * it on, put the PDF in public/reports/ and set `file` to its path there
 * ("reports/<name>.pdf"); list any explainers in `explainers`, each as
 * { slug, title } under policyengine.org/uk/research. The title follows the
 * Autumn Budget report's; confirm it with the report.
 */
export const REPORT = {
  title: "Scottish Budget 2027-28 policies explained",
  note: "Each measure we model, our estimates beside the official costings, and how we made them.",
  file: null,
  explainers: [],
};

export const RESEARCH_URL = "https://policyengine.org/uk/research";

/**
 * A section of the view, laid out as the other views' sections are: a
 * heading with its icon and a one-line summary, then its topics, each
 * folded until asked for. `note`, where given, is an open card above the
 * topics; `lead` comes first, under the heading.
 */
function MethodSection({ id, title, summary, lead, note = null, children }) {
  return (
    <section id={id} className="method-section" aria-label={title}>
      <SectionHeading id={`${id}-heading`} icon={SECTION_ICONS[id]} title={title} subtitle={summary} />
      {lead}
      {note && <div className="card method-card">{note}</div>}
      {children && <div className="card method-card method-topics">{children}</div>}
    </section>
  );
}

/**
 * Our report and explainers, as on the Autumn Budget 2026 dashboard: a card
 * whose button downloads the PDF, then links to our explainers. Nothing at
 * all until the report's `file` is set (REPORT above).
 *
 * @param {Object} [props]
 * @param {Object} [props.report] - The report to offer; REPORT by default
 */
export function ReportCard({ report = REPORT }) {
  if (!report.file) return null;
  return (
    <div className="card method-card" id="method-report" data-testid="report-card">
      <div className="method-report">
        <div className="method-report-text">
          <p className="method-report-eyebrow">Our report</p>
          <p className="method-report-title">{report.title}</p>
          <p className="method-report-note">{report.note}</p>
        </div>
        <a className="method-report-button" href={`${BASE_PATH}/${report.file}`} download>
          <FileDown size={18} aria-hidden="true" />
          Download the PDF
        </a>
      </div>
      {report.explainers.length > 0 && (
        <>
          <p className="method-report-eyebrow method-explainers-title">Our explainers</p>
          <ul className="method-explainers">
            {report.explainers.map(({ slug, title }) => (
              <li key={slug}>
                <ExternalLink href={`${RESEARCH_URL}/${slug}`}>{title}</ExternalLink>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** A shared term, linked to its definition under "Terms the charts use". */
const Term = ({ id, children }) => <AnchorLink id={glossaryAnchor(id)}>{children}</AnchorLink>;

/**
 * Opened at an anchor (a link from another view, an address with a hash,
 * or a changed hash): open the topic it is folded in and bring it into
 * view. Looks for up to 3 seconds, as the view may still be mounting.
 */
function useRevealLinkedAnchor() {
  useEffect(() => {
    let timer = 0;
    const reveal = (id) => {
      clearTimeout(timer);
      let tries = 0;
      const attempt = () => {
        if (revealAnchor(id, { smooth: false })) return;
        if ((tries += 1) < 30) timer = setTimeout(attempt, 100);
      };
      timer = setTimeout(attempt, 150);
    };
    const hash = window.location.hash.slice(1);
    if (hash) reveal(safeDecode(hash));
    const onOpenView = (event) => {
      const { tab, anchor } = event.detail || {};
      if (tab === "methodology" && anchor) reveal(anchor);
    };
    const onHashChange = () => {
      const id = window.location.hash.slice(1);
      if (id) reveal(safeDecode(id));
    };
    window.addEventListener(OPEN_VIEW_EVENT, onOpenView);
    window.addEventListener("hashchange", onHashChange);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(OPEN_VIEW_EVENT, onOpenView);
      window.removeEventListener("hashchange", onHashChange);
    };
  }, []);
}

/** "2027-28 and 2028-29", or "2027-28, 2028-29 and 2029-30". */
/** The current-law outlook in a sentence, from its file's meta (public/data/outlook.json). */
function outlookLine(outlook) {
  const meta = outlook.meta ?? {};
  const years = meta.years ?? [];
  const span = years.length ? ` for ${years[0].label} to ${years.at(-1).label}` : "";
  const floor = meta.floors?.disclosure_floor;
  return `Incomes and poverty in Scotland under current law, before any measure, from one run of the baseline on the ${
    meta.forecast?.vintage ?? "OBR"
  } forecast${span}: median income in ${meta.price_base ?? "the Budget year's"} prices and the Gini coefficient, beside the UK's, and growth by fifth and by tenth of people by income; absolute poverty (below 60% of the 2024-25 UK median income, held constant in real terms) and relative poverty (below 60% of the year's UK median income, as the Scottish Government measures it), before and after housing costs, by group, and their depth.${
    (meta.poverty_splits ?? []).length
      ? ` Poverty is also split by ${meta.poverty_splits.map((split) => split.label.toLowerCase()).join("; ")}: a split is shown only when every one of its groups rests on ${meta.floors?.split_floor ?? 30} or more survey households in every year, because a smaller group's rate moves by points when one or two households cross the line.`
      : ""
  }${
    floor ? ` A figure resting on fewer than ${floor} survey households is withheld.` : ""
  } It is not re-run with the measures.`;
}

/**
 * Current law decided before the statement that the model lacks (the
 * baseline plan's list, docs/METHOD.md). An item the file still carries as
 * a Budget measure (a registry row that is not in_baseline) is left out
 * here, so the page never calls one thing both; the registry's clean-up
 * moves those two to this list alone.
 */
const CURRENT_LAW_NOT_MODELLED = [
  { name: "Child Winter Heating Payment" },
  { name: "Winter Heating Payment" },
  { name: "Best Start Grant and Best Start Foods" },
  { name: "Young Carer Grant" },
  { name: "Job Start Payment" },
  { name: "the Carer Additional Person Payment" },
  { name: "council tax Bands I and J (from 2028)", id: "council_tax_bands_i_j" },
  { name: "the £100 Household Energy Payment (a council tax rebate, paid in 2026-27)", id: "council_tax_energy_credit" },
];
const capitalise = (text) => text.charAt(0).toUpperCase() + text.slice(1);
function currentLawNotModelled(measures) {
  const budget = new Set(measures.filter((m) => !m.in_baseline).map((m) => m.id));
  return CURRENT_LAW_NOT_MODELLED.filter((item) => !item.id || !budget.has(item.id)).map((item) => item.name);
}

/** A link's fragment, decoded; a malformed one (#%E0%A4) as it is, never a thrown URIError. */
function safeDecode(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Names in words: "A", "A and B", "A, B and C". */
const listText = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

const yearList = (years) => {
  const labels = years.map((y) => y.label);
  return labels.length > 1 ? `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}` : labels[0] ?? "";
};

/** A list of measures, each its name linked to its card on the Policies tab, and a reason. */
function MeasureReasons({ measures }) {
  return (
    <ul className="mm-reasons">
      {measures.map((measure) => (
        <li key={measure.id}>
          <span className="mm-reason-name">
            <CircleSlash className="method-row-icon" aria-hidden="true" strokeWidth={1.75} />
            <PolicyLink id={measure.id}>{measure.name}</PolicyLink>
          </span>
          <span className="mm-reason-why">{whyNotModelled(measure)}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The Methodology view: how the other views' figures are made, gathered in
 * one place, with a contents list beside it, in the Autumn Budget 2026
 * dashboard's layout. Each section says in one line what it covers; the
 * rest is in its folded topics. The basis, the model and data line, the
 * disclosure floors and the years are read from results.json's meta, the
 * measures from its catalogue; nothing here is a model figure.
 *
 * @param {Object} props
 * @param {Object} props.meta - results.json's meta
 * @param {Array<Object>} props.measures - The catalogue's measures (or results.json's)
 */
export default function MethodologyPage({ meta, measures, outlook = null }) {
  useRevealLinkedAnchor();
  const years = meta.years ?? [];
  // The Budget's measures without figures: decisions made before it are in every figure, not here
  const notModelled = measures.filter((measure) => !isModelled(measure) && !measure.in_baseline);
  const notComputable = measures.filter((measure) => measure.status === "not-computable");
  // Modelled and in the household calculator; their population results are under review
  const held = heldMeasures(measures);
  // The data's limits each measure's results.json entry names (caveats[],
  // the registry's data limits that leave it computable), each once with
  // the measures it applies to
  const caveats = [];
  for (const measure of measures) {
    for (const text of measure.caveats ?? []) {
      const found = caveats.find((c) => c.text === text);
      if (found) found.names.push(measure.name);
      else caveats.push({ text, names: [measure.name] });
    }
  }
  const budgetYear = budgetYearOf(meta)?.year ?? null;
  const calculator = calculatorMeasures(measures, budgetYear);
  // The years the calculator and the examples can be asked for (household_examples.EXAMPLE_YEARS)
  const calculatorYears = (meta.years ?? []).filter(({ year }) => budgetYear !== null && year <= budgetYear).map(({ label }) => label);
  // The household form calls the calculator's service when the build has
  // its address (householdApi.js), as the Household calculator view decides
  const liveCalculator = householdApiUrl() !== null;
  const engineLabel = meta.engine_label ?? `build ${meta.dataset}, policyengine-uk ${meta.policyengine_uk}`;
  const forecast = meta.forecast?.vintage ?? "OBR forecast";
  // Decisions made before the statement, in every figure (results.json in_baseline)
  const decided = measures.filter((measure) => measure.in_baseline).map((measure) => measure.name);
  // Council results come with the local-area file's build in meta; until
  // results.json carries them, the By area lines say they are not available
  const localArea = meta.local_area_dataset ?? null;
  // While the setting hides By area, results.json has no council table and
  // the lines say why they are not shown (publishedViews.json hidden_sections)
  const councilsHidden = !COUNCILS_PUBLISHED;
  const COUNCILS_NOT_SHOWN =
    "Council results are not shown in this analysis. They would come from the local-area file, which is not calibrated to property income by council, so its differences between councils for the property income rates would not be reliable.";
  const ageFloor = `An age group's figure resting on fewer than ${meta.disclosure_floor} survey households whose income changes is withheld, as is a second group's, so the figure for all ages cannot give it back.`;
  const councilFloor = `A council figure resting on fewer than ${meta.disclosure_floor} survey households is withheld, as is one that would give a withheld figure back.`;

  return (
    <div className="methodology-tab" data-testid="methodology">
      <MethodContents sections={METHOD_CONTENTS} />

      <div className="method-body">
        <MethodSection
          id={METHOD_SECTIONS.overview}
          title="At a glance"
          summary={
            <>
              We run <SourceLink id="policyengine_uk_model">PolicyEngine UK</SourceLink> on a survey of UK households,
              with and without each measure, for {yearList(years)}; the results are for households in Scotland, weighted
              to its population.
            </>
          }
          lead={<ReportCard />}
        >
          <Topic
            id={METHOD_ANCHORS.glossary}
            title="Terms the charts use"
            preview="Net income, housing costs, deciles, poverty and other terms, one line each"
          >
            <MethodGlossary />
          </Topic>
        </MethodSection>

        <MethodSection
          id={METHOD_SECTIONS.data}
          title="Data"
          summary={
            <>
              Households from the <SourceLink id="frs">Family Resources Survey</SourceLink>, which feed{" "}
              <SourceLink id="microcosm">Microcosm</SourceLink>, PolicyEngine&apos;s calibrated dataset.
            </>
          }
          lead={
            <div className="card method-card" id={METHOD_ANCHORS.engine}>
              <p className="method-engine" data-testid="replication">
                Built with PolicyEngine UK on Microcosm, PolicyEngine&apos;s calibrated survey dataset: {engineLabel}.
                Replication code: <ExternalLink href={`https://github.com/${REPO}`}>{REPO}</ExternalLink>.
              </p>
            </div>
          }
        >
          <Topic title="The dataset" preview="Dataset · Survey · Weights · Projection · Geography · Small groups">
            <FactList
              items={[
                [
                  "Dataset",
                  <>
                    The national Microcosm file, build <code>{meta.dataset}</code>, certified in policyengine.py{" "}
                    {meta.policyengine}, which checks the file before every run.
                  </>,
                ],
                [
                  "Survey",
                  "The Family Resources Survey for 2024-25: households across the UK, of which those in Scotland give the results here.",
                ],
                [
                  "Weights",
                  "Microcosm's calibrated weights, which match the survey to official totals. The page publishes no weights.",
                ],
                [
                  "Projection",
                  <>
                    Each year&apos;s figures are projected from 2024-25 on the{" "}
                    <ForecastLink forecast={meta.forecast}>{forecast}</ForecastLink> forecast, which every simulation uses.
                  </>,
                ],
                [
                  "Geography",
                  councilsHidden
                    ? `Scotland as a whole. The national file has no geography below region. ${COUNCILS_NOT_SHOWN}`
                    : localArea
                      ? `Scotland as a whole for most figures, from the national file. Council results come from the local-area file in the same release (${localArea}), which reweights the Scottish sample to each council's population, households, tenure, council tax bands, HMRC income and Universal Credit households. Differences between councils come out narrower than in official figures, notably for income tax per taxpayer, and council tax follows each survey household's reported bill rather than its council's charge. ${councilFloor}`
                      : "Scotland as a whole. The national file has no geography below region, and council results are not shown until the local data's fit is checked.",
                ],
                [
                  "Small groups",
                  <>
                    A figure resting on too few survey households is withheld: see{" "}
                    <AnchorLink id={METHOD_SECTIONS.disclosure}>Disclosure</AnchorLink>.
                  </>,
                ],
              ]}
            />
          </Topic>
          <Topic title="Published files" preview="Checks">
            <FactList
              items={[
                [
                  "Checks",
                  "The page reads files of aggregates only: the results, the Commission's forecasts and the current-law outlook. Each figure resting on too few survey households is withheld when the results are written. The JavaScript check runs before every build, and the Python one, with the same rules on the shared cases, in every pull request and at G4. They refuse record identifiers, weights, any area code but the 32 council areas' (and those only as a council's code), an exact count of survey households, and a figure with no band of survey households or on a band too small for its floor. On a released build the JavaScript check also refuses results, forecasts or an outlook that are not final.",
                ],
              ]}
            />
          </Topic>
        </MethodSection>

        <MethodSection
          id={METHOD_SECTIONS.basis}
          title="Basis"
          summary="Every figure on the page uses one basis, stated here once."
          note={
            <>
              <FactList
                items={Object.entries(meta.basis ?? {}).map(([key, value]) => [BASIS_LABELS[key] ?? key, value])}
              />
              <p className="method-lead" data-testid="basis-note">
                We compare our static figures with the Scottish Fiscal Commission&apos;s static costings, which it
                publishes for tax measures. Its figures after behavioural responses, the ones in its headline tables,
                show beside them and are not compared. For social security it publishes one figure.
              </p>
            </>
          }
        />

        <MethodSection
          id={METHOD_SECTIONS.model}
          title="Model and policies"
          summary="Each measure is a change to the model's parameters or rules, scored against current law."
        >
          <Topic title="The model" preview="Model · Baseline · Static · Years · Prices">
            <FactList
              items={[
                [
                  "Model",
                  <>
                    <SourceLink id="policyengine_uk_model">PolicyEngine UK</SourceLink> {meta.policyengine_uk}, a static
                    microsimulation model of the UK tax and benefit system, through policyengine.py {meta.policyengine}.
                  </>,
                ],
                [
                  "Baseline",
                  `Current law and the decisions made before the 3 December statement: current law as policyengine-uk ${meta.policyengine_uk} has it, including its Scottish Carer Supplement${decided.length ? `, with ${listText(decided)}` : ""}. They are in every figure, with and without the measures, and are not policies to choose. A measure with a baseline of its own is scored against that baseline.`,
                ],
                ["Static", "No behavioural response unless a measure says so."],
                ["Years", `${yearList(years)}: fiscal years, April to March.`],
                ["Prices", "Cash, in nominal terms."],
              ]}
            />
          </Topic>
          <Topic title="How measures are modelled" preview="Parameters · Formulas · Not computable">
            <FactList
              items={[
                ["Parameters", "Most measures change a rate, threshold or amount in the model."],
                ["Formulas", "Where a parameter is not enough, the measure's rules are written into the model for it."],
                [
                  "Not computable",
                  "A measure that acts only through something the data do not hold is published as not computable, with the reason, never as £0.",
                ],
              ]}
            />
          </Topic>
          {notModelled.length > 0 && (
            <Topic
              id={METHOD_ANCHORS.notModelled}
              title="Not modelled"
              preview="Why some Budget measures have no figures here"
            >
              <MeasureReasons measures={notModelled} />
            </Topic>
          )}
        </MethodSection>

        <MethodSection
          id={METHOD_SECTIONS.population}
          title="Population impact"
          summary="How the Population impact charts are made: revenue, incomes by decile, winners and losers, and Scotland against England."
        >
          <Topic
            id={METHOD_ANCHORS.publicFinances}
            title="Public finances"
            preview="Budgetary impact · Net change · Official costings"
          >
            <FactList
              items={[
                [
                  "Budgetary impact",
                  "Each measure's gross cost or yield to the Scottish Government, £bn a year, before any block grant adjustment. Positive is more revenue, negative a cost. It is the static change in households' net income with its sign reversed, so where a measure also moves Universal Credit or council tax, part of it falls on the UK Government or councils.",
                ],
                [
                  "Net change",
                  "The selected measures' figures added up. A withheld figure is left out of the total, and the page says so.",
                ],
                [
                  "Official costings",
                  <>
                    The <SourceLink id="sfc_costings">Scottish Fiscal Commission</SourceLink>&apos;s costings beside ours:
                    its static costing where it gives one, compared with ours, and its figure after behaviour beside it.
                  </>,
                ],
              ]}
            />
          </Topic>
          <Topic
            id={METHOD_ANCHORS.byIncome}
            title="Distribution"
            preview="Income deciles · Absolute change · Relative change · Winners and losers"
          >
            <FactList
              items={[
                [
                  "Income deciles",
                  <>
                    Households in Scotland ranked against each other by{" "}
                    <Term id="equivalised">equivalised</Term> household net income, weighted by people.
                  </>,
                ],
                [
                  "Absolute change",
                  "The average change in household net income in each decile, £ a year. Each measure's own effect, so the measures add up.",
                ],
                ["Relative change", "A decile's change in net income over its net income before the measures."],
                [
                  "Winners and losers",
                  "People in households better or worse off by more than £1 a year, from one run of every measure together.",
                ],
              ]}
            />
          </Topic>
          <Topic
            id={METHOD_ANCHORS.restOfUk}
            title="Scotland and England"
            preview="Better or worse off · Left out of both sides · England's £100 payment · Example households · Household types by income"
          >
            <FactList
              items={[
                [
                  "Better or worse off",
                  "Every Scottish household's net income for the year is worked out twice for the same people and incomes: under Scotland's taxes and benefits, and under England's. Wales and Northern Ireland share England's income tax on earnings and property income in 2027-28, but not all of its benefits, nor its £100 payment of 2026-27, so the comparison is with England. The model sets each devolved policy by a household's country, so the second has England's income tax schedule, no Scottish Child Payment, Carer's Allowance in place of Carer Support Payment and the Winter Fuel Payment in place of the Pension Age Winter Heating Payment, and the means-tested benefits that follow. The people in households better and worse off by more than £1 a year are counted, under current law and with every measure, for Scotland and each tenth of income.",
                  Scale,
                ],
                [
                  "Left out of both sides",
                  "Council tax and Council Tax Reduction: the model has the household's Scottish bill, not what its home would pay elsewhere, and no Council Tax Reduction scheme for working-age households in most of England. England's funded childcare, student support and Healthy Start vouchers, whose Scottish counterparts the model does not have, are left out too. Results for Scotland alone keep Council Tax Reduction.",
                ],
                [
                  "England's £100 payment",
                  "Under England's rules, a household in council tax Bands A to D is paid England's £100 Household Energy Payment in 2026-27. The comparison keeps the household's Scottish band, but Scotland's and England's bands cover different 1991 values: a home valued at £75,000 in April 1991 is in Band E in Scotland and Band D in England. So a home near a band's edge may be paid in one country and not the other, which can change whether its household is better or worse off in that year. The model also takes each household to be liable for its home's council tax, as the payment requires.",
                ],
                [
                  "England",
                  "Each example household, and your own, has a twin under England's rules on the same incomes, with its own council tax and Council Tax Reduction. The difference is in net income.",
                ],
                [
                  "Income tax curve",
                  "Net income at each £1,000 of income in each year, in Scotland under current law and with the measures and under England's rules, for several types of household, with the marginal effective tax rate: the share of each extra pound lost to taxes and withdrawn benefits. Under each chart, how many people in Scotland have each income, from the survey data, in £5,000 bands rounded to the nearest 100; a band on fewer than 3 survey households is withheld. Each band rests on the survey's Scottish sample, so the bands are lumpier than figures from all tax records, most of all at high incomes and for rental profit and private pensions: they show the broad shape.",
                ],
              ]}
            />
          </Topic>
          <Topic
            id={METHOD_ANCHORS.area}
            title="By area, by age and living standards"
            preview={
              councilsHidden
                ? "Age groups · Household groups · Inequality and growth"
                : localArea
                  ? "Council areas on the map · Age groups · Household groups · Inequality and growth"
                  : "Age groups · Household groups · Inequality and growth · Council results not available yet"
            }
          >
            <FactList
              items={[
                [
                  "By area",
                  councilsHidden
                    ? COUNCILS_NOT_SHOWN
                    : localArea
                      ? `The average change in household income in each of Scotland's 32 council areas is on the map. ${councilFloor}`
                      : "Not available for this analysis yet. Council results wait for a check of the local data's fit to income tax by council.",
                  MapIcon,
                ],
                [
                  "By age",
                  `The average change in household income per person in each age group. Each person takes the change in the net income of the household they live in. A household's change counts once for each member, so the age groups do not add up to the cost. ${ageFloor}`,
                ],
                [
                  "Household scatter",
                  `Households in Scotland in groups: by net income under current law, in bands of £10,000, and by the change in their net income. The chart shares about 500 dots among the groups by their number of households, each to the nearest 100, so every dot stands for about the same number of households. The table lists every group. A group resting on fewer than ${meta.disclosure_floor} survey households is left out. The groups do not add up across policies, so the chart shows one policy on its own, or every policy together from one run.`,
                ],
                [
                  "Living standards",
                  "The change the policies make to the Gini coefficient of household income, and to the real income growth on the year before of each fifth, or each tenth, of people by income. A tenth of Scotland's sample is small, so its growth is uneven from year to year: the chart shows fifths first. Each figure comes from one run of the model: one policy on its own against current law, or every policy together, so the figures do not add up across policies. Growth under current law is the Pre-measures forecast's, and growth with the policies is that growth with the policies' effect applied to it.",
                ],
              ]}
            />
          </Topic>
        </MethodSection>

        <MethodSection
          id={METHOD_SECTIONS.personal}
          title="Household calculator"
          summary={
            liveCalculator
              ? `Example households in Scotland, computed with every calculator measure in each year, and your own household, computed when you ask${meta.placeholder ? ", under current law until the measures are set on the day" : " with the same measures"}.`
              : "Example households in Scotland, computed with every calculator measure in each year. Entering your own household is not available for this analysis yet."
          }
        >
          <Topic
            id={METHOD_ANCHORS.householdCalc}
            title="How a household's result is worked out"
            preview="Examples · Every measure applied · Each policy · Where you sit · Across earnings · England · Take-up · Couples"
          >
            <FactList
              items={[
                ["Examples", "A set of example households, computed with the model when the results are made, not by a live calculator. The bars on their cards are the same household in each year, with the same earnings, rent and rental profit in cash. The landlord's rental profit is after allowable expenses, with no mortgage interest."],
                [
                  "Every measure applied",
                  calculator.length
                    ? { lead: "Each example has every one of these together:", points: calculator.map((measure) => measure.name) }
                    : "None yet.",
                ],
                ["Year", calculatorYears.join(" or ")],
                [
                  "Each policy",
                  "Each measure in force alone, against current law, with the taxes and benefits it moves. What the measures do together beyond the sum of their own effects is a step of its own, so the steps add up to the change.",
                  Sigma,
                ],
                [
                  "Income, taxes and benefits",
                  "Market income, each tax, each benefit and pension contributions, as the model counts them in household net income. The rows add up to net income on both sides.",
                  Banknote,
                ],
                [
                  "Where you sit",
                  <>
                    The household&apos;s <Term id="equivalised">equivalised</Term> net income among people in Scotland, under
                    current law and with every measure, each ranked on its own side. A point on the curve is the average
                    income of the people in a band one percentile wide, to the nearest £10, on 10 or more{" "}
                    <Term id="surveyHouseholds">survey households</Term>; a narrower band is left out. Income here is as the
                    calculator counts it: without public services in kind, and before the taxes its questions do not cover
                    (duties on fuel, alcohol, tobacco and gambling, vehicle tax, capital gains tax, business rates and stamp
                    duty). The change is set beside the average change of each income tenth.
                  </>,
                  ChartColumn,
                ],
                [
                  "Across earnings",
                  "The household run again with the first adult's pay from nothing to £150,000 (or twice their pay, if more), everything else as it is. The marginal rate is the share of each extra pound that tax takes and withdrawn benefits remove; the household's own is over its next £200.",
                  TrendingUp,
                ],
                [
                  "England",
                  "Each household has a twin under England's rules on the same incomes, with its own council tax and Council Tax Reduction, which the model cannot work out there for most working-age households.",
                ],
                [
                  "Take-up",
                  "Example households claim every benefit they are eligible for, unless marked as not claiming. Population figures use the take-up in the survey data instead.",
                ],
                ["Couples", "Every couple is treated as married, as the calculator does not ask, so the Marriage Allowance can apply.", Users],
              ]}
            />
          </Topic>
          <Topic
            id={METHOD_ANCHORS.yourHousehold}
            title="Your own household"
            preview={liveCalculator ? "Computed when you ask · The same measures · Council tax" : "Not available yet"}
          >
            <FactList
              items={
                liveCalculator
                  ? [
                      [
                        "Computed when you ask",
                        "PolicyEngine UK computes your answers with the same code as the examples: under current law, with the measures, and under England's rules. It uses your answers only, no survey data.",
                        Calculator,
                      ],
                      [
                        "The same measures",
                        meta.placeholder
                          ? "None until the measures are set on the day: until then it gives your household's net income under current law."
                          : "Every measure the examples apply.",
                        Calculator,
                      ],
                      [
                        "Council tax",
                        "Your 2026-27 bill as you enter it, or an estimate from your council's Band D (or Scotland's average) and your band, less the 25% single person discount where one adult lives there. A home where everyone is under 18, or 18 or 19 and at school or college, is exempt. The bill grows to the year as each side's council tax grows.",
                        Banknote,
                      ],
                    ]
                  : [
                      [
                        "Not available",
                        "Entering your own household is not available for this analysis yet. The example households above are computed for this analysis.",
                        Info,
                      ],
                    ]
              }
            />
          </Topic>
        </MethodSection>

        <MethodSection
          id={METHOD_SECTIONS.living}
          title="Pre-measures forecast"
          summary={`The forecast behind our figures, and the Scottish Fiscal Commission's economy forecasts beside its last ones. ${
            outlook
              ? "Incomes and poverty under current law come from one run of the baseline."
              : "Incomes and poverty under current law are not available for this analysis yet."
          }`}
        >
          <Topic id={METHOD_ANCHORS.forecastFeed} title="The forecast behind every figure" preview="Forecast · Forecast changes · Current-law outlook">
            <FactList
              items={[
                [
                  "Forecast",
                  <>
                    Every simulation, with and without the measures, runs on the{" "}
                    <ForecastLink forecast={meta.forecast}>{forecast}</ForecastLink> forecast, applied before the data load.
                  </>,
                ],
                [
                  "Forecast changes",
                  <>
                    The <SourceLink id="sfc_costings">Scottish Fiscal Commission&apos;s</SourceLink> headline economy
                    forecasts as it publishes them with the Budget, by financial year: its December 2026 forecast beside
                    its January 2026 one. They are shown for comparison and do not feed our figures.
                  </>,
                ],
                [
                  "Current-law outlook",
                  outlook ? outlookLine(outlook) : "Incomes and poverty without the measures: not available for this analysis yet.",
                ],
              ]}
            />
          </Topic>
        </MethodSection>

        <MethodSection
          id={METHOD_SECTIONS.disclosure}
          title="Disclosure"
          summary="Figures resting on too few survey households are withheld, as the survey's licence requires."
          note={
            <div data-testid="disclosure-rules">
              <p className="method-rule">
                Decile cells resting on fewer than {`${meta.disclosure_floor} survey households`} are withheld, and so are
                Scotland-wide figures (a measure&apos;s cost, winners and losers, and people compared with the rest of
                the UK) resting on fewer than {meta.headline_floor}.
              </p>
              <p className="method-rule">
                The counts are of <Term id="surveyHouseholds">survey households</Term>: the model&apos;s data hold
                several records for each. A change rests on those whose income changes by more than £1 a year; where none
                does, on those whose income changes at all; and only where no one&apos;s does, on every survey household in
                the cell. A share needs that many on every side (those who gain, lose or see little
                change), since each side can be had from the others; a side with no one in it needs none. A measure&apos;s
                deciles add up to its cost, and its councils to Scotland&apos;s change, so the total less the cells
                shown gives the withheld cells back together. While the survey households whose income changes in those
                withheld cells are some but fewer than {meta.disclosure_floor}, the shown cell with the fewest of them is
                withheld too; if no shown cell has any, every cell is withheld.
              </p>
              <p className="method-rule">
                A withheld figure reads &ldquo;withheld&rdquo;, never zero or blank, and a total leaves it out and says
                so. A figure&apos;s support is shown only as a band of survey households (under 10, 10 to 29, or 30 or
                more), never as a count.
              </p>
            </div>
          }
        />

        <MethodSection
          id={METHOD_SECTIONS.limitations}
          title="Limitations"
          summary="What the figures leave out, and what to read them with."
        >
          <Topic
            id={METHOD_ANCHORS.limits}
            title="What the figures leave out"
            preview={`Not modelled · ${held.length > 0 ? "Under review · " : ""}Current law not modelled · Geography · ${caveats.length > 0 ? "Data limits · " : ""}Not computable`}
          >
            <FactList
              items={[
                [
                  "Not modelled",
                  "Air Departure Tax, non-domestic rates, behaviour in property purchases, and spending other than cash payments to households.",
                  CircleSlash,
                ],
                ...held.map((measure) => [
                  "Under review",
                  <span key={`held-${measure.id}`} data-testid="held-measure">
                    <PolicyLink id={measure.id}>{measure.name}</PolicyLink>: no figure from the survey has it, including
                    those for every measure together. The example households and the income tax lines by household type
                    use no survey data, so they have it. {measure.reason}
                  </span>,
                  Info,
                ]),
                [
                  "Current law not modelled",
                  `${capitalise(listText(currentLawNotModelled(measures)))}. The model has none of them, so no figure here includes them.`,
                  CircleSlash,
                ],
                [
                  "Geography",
                  localArea
                    ? "Council results reweight the Scottish sample to each council, so differences between councils come out narrower than in official figures."
                    : "Scotland as a whole. Council results are not shown until the local data's fit is checked.",
                ],
                ...caveats.map((c) => ["Data limit", `${c.text} (${c.names.join(", ")})`, HeartPulse]),
                ...(notComputable.length > 0
                  ? [
                      [
                        "Not computable",
                        <span key="not-computable" data-testid="not-computable-links">
                          With the reason on each card:{" "}
                          {notComputable.map((measure, index) => (
                            <span key={measure.id}>
                              {index > 0 && ", "}
                              <PolicyLink id={measure.id}>{measure.name}</PolicyLink>
                            </span>
                          ))}
                          .
                        </span>,
                      ],
                    ]
                  : []),
              ]}
            />
          </Topic>
          <Topic title="Measures added up" preview="Revenue and decile charts · Winners and losers · Living standards">
            <FactList
              items={[
                [
                  "Net change",
                  <>
                    The revenue and decile charts add up <Term id="ownRuns">each measure&apos;s own run</Term>, which
                    leaves out how measures interact. Winners and losers and the comparison with England come
                    from one run of every measure together. The Gini coefficient, growth by decile and the household
                    scatter show one policy&apos;s own run, or the run of every measure together.
                  </>,
                  Sigma,
                ],
              ]}
            />
          </Topic>
        </MethodSection>
      </div>
    </div>
  );
}
