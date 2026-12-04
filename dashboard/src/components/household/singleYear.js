/**
 * What the Household calculator shows of one answer (answer.js's shape):
 * the per-policy rows, the programme table and the marginal tax rates.
 * Pure functions, so the page and its tests read the same numbers.
 *
 * Ported from the Autumn Budget 2026 dashboard's utils/singleYear.js, with
 * `headlineTotals` from its personal/SingleYearResults.jsx and
 * `consistentRound` from its utils/householdImpactApi.js, under the same
 * names and signatures. Left out, as nothing here uses them: the VAT row's
 * name and the fuel duty note (no Scottish measure changes either), the
 * measures only the calculator applies, the English rent areas and the
 * Methodology view's text.
 */
import { CHART_COLOURS } from "../../utils/chartTheme";
import { yearLabel } from "../../utils/displayYears";
import { shortNameOf } from "../../utils/policyDetails";

export const MINUS = "−";

/** "£1,234", whole pounds, a true minus. */
export function money(value) {
  const rounded = Math.round(value);
  const text = `£${Math.abs(rounded).toLocaleString("en-GB")}`;
  return rounded < 0 ? `${MINUS}${text}` : text;
}

/** "+£40", "−£430", "£0": a change, signed. */
export function signedMoney(value) {
  const rounded = Math.round(value);
  if (rounded === 0) return "£0";
  return rounded > 0 ? `+${money(rounded)}` : money(rounded);
}

/**
 * The whole-pound totals the tiles show; the policy rows add up to
 * `change`. The change is the rounded change itself (as the example cards
 * and the strip show it), never the difference of two rounded totals,
 * which can be £1 out (£108.38 is +£108, not 70,159 − 70,050 = +£109);
 * after is before plus it, so the waterfall adds up.
 */
export function headlineTotals(net) {
  const before = Math.round(net.before);
  const change = Math.round(Number.isFinite(net.change) ? net.change : net.after - net.before);
  return { before, after: before + change, change };
}

/**
 * Whole pounds that add up to the rounded total (largest remainder): each
 * value rounded, then the rows whose rounding moved them furthest nudged by
 * £1 until the sum matches. Used only when the values already sum to the
 * total within £1.
 *
 * @param {number[]} values
 * @param {number} total
 * @returns {number[]}
 */
export function consistentRound(values, total) {
  const rounded = values.map((value) => Math.round(value));
  let diff = Math.round(total) - rounded.reduce((sum, value) => sum + value, 0);
  const order = values
    .map((value, index) => ({ index, residual: value - rounded[index] }))
    // Most under-rounded first when adding, most over-rounded when taking
    .sort((a, b) => (diff > 0 ? b.residual - a.residual : a.residual - b.residual));
  for (let i = 0; diff !== 0 && i < order.length * 2; i += 1) {
    const { index } = order[i % order.length];
    const step = diff > 0 ? 1 : -1;
    rounded[index] += step;
    diff -= step;
  }
  return rounded.map((value) => (Object.is(value, -0) ? 0 : value));
}

/**
 * Programme names, in sentence case (as the dashboard writes them; council
 * tax as this dashboard writes it). The engine's names for the same
 * programme are here too (council_tax_benefit, winter_fuel_allowance,
 * pawhp), as a file or service from before the Autumn Budget's rows gives
 * those. A row not listed keeps the name it comes with.
 */
export const PROGRAMME_LABELS = {
  income_tax: "Income tax",
  earned_income_tax: "On earnings",
  savings_income_tax: "On savings",
  dividend_income_tax: "On dividends",
  property_income_tax: "On property income",
  child_benefit_charge: "High Income Child Benefit Charge",
  national_insurance: "National Insurance",
  student_loan_repayments: "Student loan repayment",
  council_tax: "Council tax",
  fuel_duty: "Fuel duty",
  tv_licence: "TV licence",
  pension_contributions: "Pension contributions from pay",
  other_taxes: "Other taxes",
  universal_credit: "Universal Credit",
  uc_standard_allowance: "Standard allowance",
  uc_child_element: "Child element",
  uc_housing_costs_element: "Housing element",
  uc_childcare_element: "Childcare element",
  uc_carer_element: "Carer element",
  benefit_cap: "Benefit cap",
  council_tax_reduction: "Council Tax Reduction",
  council_tax_benefit: "Council Tax Reduction",
  carers_allowance: "Carer's Allowance",
  child_benefit: "Child Benefit",
  tax_free_childcare: "Tax-Free Childcare",
  housing_benefit: "Housing Benefit",
  household_energy_payment: "Household Energy Payment",
  pension_credit: "Pension Credit",
  state_pension: "State Pension",
  winter_fuel_payment: "Winter Fuel Payment",
  winter_fuel_allowance: "Winter Fuel Payment",
  // Scotland's own
  scottish_child_payment: "Scottish Child Payment",
  carer_support_payment: "Carer Support Payment",
  scottish_carer_supplement: "Scottish Carer Supplement",
  pension_age_winter_heating_payment: "Pension Age Winter Heating Payment",
  pawhp: "Pension Age Winter Heating Payment",
  two_child_limit_payment: "Two Child Limit Payment",
  benefit_cap_mitigation: "Benefit cap mitigation",
  free_childcare: "Free childcare hours",
  universal_childcare_entitlement: "Universal hours (3- and 4-year-olds)",
  extended_childcare_entitlement: "Working parents' hours",
  targeted_childcare_entitlement: "Disadvantaged 2-year-olds' hours",
  other_benefits: "Other benefits",
  employment_income: "Employment income",
  self_employment_income: "Self-employment income",
  dividend_income: "Dividends",
  savings_interest_income: "Savings interest",
  property_income: "Property income",
  private_pension_income: "Private pension",
  other_income: "Other income",
};

// The breakdown's top rows, in Spring Statement's order: market income,
// taxes, benefits, pension contributions. Each opens to its programmes.
export const GROUPS = [
  { id: "income", label: "Market income", color: CHART_COLOURS.marketIncome },
  { id: "tax", label: "Taxes", color: CHART_COLOURS.noChange },
  { id: "benefit", label: "Benefits", color: CHART_COLOURS.gain },
  { id: "pension", label: "Pension contributions", color: CHART_COLOURS.pensionContributions },
];

// A row the API files under taxes that the breakdown shows as its own
// top row, as Spring Statement does
const OWN_GROUP = { pension_contributions: "pension" };
const NEGATIVE_GROUPS = new Set(["tax", "pension"]);
const groupOf = (row) => OWN_GROUP[row.id] ?? row.group ?? "benefit";

// The dashboard's sentence-case names first; the API's labels ("Income
// Tax") for a row this list does not know
const programmeLabel = (row) =>
  PROGRAMME_LABELS[row.id] ?? row.label ?? row.id.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

// This page's note on a row whose API gives none (the Scottish service's
// rows carry no notes; the Autumn Budget's do)
const PROGRAMME_NOTES = {
  income_tax: "Includes the High Income Child Benefit Charge, so Child Benefit is shown before it.",
  universal_credit: "Elements are before the earnings taper, so they can add up to more than the Universal Credit paid.",
};

/**
 * The table's rows, grouped: taxes as negative amounts, a row only where
 * before or after is not £0, the change as the effect on the household.
 */
export function programmeGroups(programmes) {
  const toRow = (row, sign) => {
    const before = sign * row.before;
    const after = sign * row.after;
    return {
      id: row.id,
      label: programmeLabel(row),
      note: row.note ?? PROGRAMME_NOTES[row.id] ?? null,
      before,
      after,
      change: typeof row.change === "number" ? sign * row.change : after - before,
      children: (row.children ?? [])
        .filter((child) => Math.round(child.before) !== 0 || Math.round(child.after) !== 0)
        .map((child) => toRow(child, sign)),
    };
  };
  return GROUPS.map((group) => ({
    ...group,
    rows: (programmes ?? [])
      .filter((row) => groupOf(row) === group.id)
      .filter((row) => Math.round(row.before) !== 0 || Math.round(row.after) !== 0)
      .map((row) => toRow(row, NEGATIVE_GROUPS.has(group.id) ? -1 : 1)),
  })).filter((group) => group.rows.length > 0);
}

// Notes about one part of a row, shown only when that part is: income
// tax's is about the High Income Child Benefit Charge, Universal Credit's
// about its elements
const NOTE_PART = {
  income_tax: (id) => id === "child_benefit_charge",
  universal_credit: (id) => id.startsWith("uc_"),
};

// Income tax's parts are before the reductions its total has: a couple's
// "On earnings" is above their income tax by the Marriage Allowance
const REDUCTIONS_NOTE =
  "Its parts are before tax reductions such as the Marriage Allowance, so they can add up to more than it. Every couple is treated as married.";
const partsAboveTotal = (row) =>
  row.id === "income_tax" &&
  ["before", "after"].some(
    (side) => Math.abs(row.children.reduce((sum, child) => sum + child[side], 0)) - Math.abs(row[side]) >= 1,
  );

/** The notes of the rows the table shows, once each: [{id, label, note}]. */
export function programmeNotes(groups) {
  const rows = groups.flatMap((group) => group.rows);
  return [
    ...rows
      .filter((row) => row.note)
      .filter((row) => !NOTE_PART[row.id] || row.children.some((child) => NOTE_PART[row.id](child.id)))
      .map((row) => ({ id: row.id, label: row.label, note: row.note })),
    ...rows
      .filter(partsAboveTotal)
      .map((row) => ({ id: `${row.id}_reductions`, label: row.label, note: REDUCTIONS_NOTE })),
  ];
}

/** The interaction row shows only from this size (£), so bars add up. */
export const INTERACTION_THRESHOLD = 1;

/**
 * Why a measure out of force in `year` has no effect on the household, for
 * its No effect row: it starts later, or it was paid before. Null when it
 * is in force. (The Autumn Budget's reads the months in its card text; here
 * the measure's first and last years, from results.json.)
 *
 * @param {{first_year: number|null, last_year?: number|null}} measure
 * @param {number|null} year
 * @param {number|null} [budgetYear] - The year a measure with no first year starts in
 */
export function outOfForceReason(measure, year, budgetYear = null) {
  if (year === null || year === undefined || !measure) return null;
  const first = measure.first_year ?? budgetYear;
  if (first && first > Number(year)) return `From ${yearLabel(first)}`;
  const last = measure.last_year ?? null;
  if (last === null || last >= Number(year)) return null;
  return last === first ? `In ${yearLabel(last)} only` : `To ${yearLabel(last)}`;
}

/**
 * The per-policy rows (the API's single-measure method): each measure's own
 * change, that measure alone at its Budget setting with the other selected
 * measures at current law. Where the combined change differs from the
 * sum of those by £1 or more, the difference is a row of its own,
 * "Interaction between policies", so the bars add up to the change. In
 * whole pounds that add up to the headline tile (largest remainder), sorted
 * by size. Measures that do not move the household at all are listed by
 * name, and measures worth under £1 separately.
 *
 * @param {{measures: Array<{id, name, change, status}>, residual: number}} byPolicy
 * @param {number} total - The headline change, as the tile shows it
 * @param {Array<{id: string, name: string}>} policies - The catalogue's measures
 * @param {number|null} [year] - The answer's year
 * @param {number|null} [budgetYear] - results.json's Budget year
 */
export function policyRows(byPolicy, total, policies, year = null, budgetYear = null) {
  const measureOf = (row) => policies.find((policy) => policy.id === row.id);
  const nameOf = (row) => measureOf(row)?.name ?? row.name ?? row.id.replace(/_/g, " ");
  // A short name for tight labels (policyDetails.js's, while it describes
  // the published measure), else the name
  const labelOf = (row) => {
    const measure = measureOf(row);
    return measure ? shortNameOf(measure) : nameOf(row);
  };
  const colorOf = (row) => measureOf(row)?.color ?? CHART_COLOURS.noChange;
  const affected = byPolicy.measures.filter((row) => row.status !== "not_affected");
  const rows = affected.map((row) => ({
    id: row.id,
    name: nameOf(row),
    label: labelOf(row),
    color: colorOf(row),
    change: row.change,
  }));
  if (Math.abs(byPolicy.residual) >= INTERACTION_THRESHOLD) {
    rows.push({
      id: "interaction",
      name: "Interaction between policies",
      color: CHART_COLOURS.noChange,
      change: byPolicy.residual,
    });
  }
  const rounded = consistentRound(
    rows.map((row) => row.change),
    total,
  );
  rows.forEach((row, index) => {
    row.rounded = rounded[index];
  });
  return {
    // Every row with its whole pounds, £0 ones too (for the table's rows)
    all: rows,
    rows: rows
      .filter((row) => row.rounded !== 0)
      .sort((a, b) => Math.abs(b.rounded) - Math.abs(a.rounded)),
    // An employer cost has its own note, not "no effect"
    noEffect: byPolicy.measures
      .filter((row) => row.status === "not_affected" && row.noteKind !== "employer_cost")
      .map(nameOf),
    // Every measure that leaves the household's net income where it was,
    // with its colour and, for an employer cost, the API's note on why. No
    // reason is kept here by measure id: that would be a measure list of
    // the page's own. Its own description says what it does and for whom
    noEffectItems: byPolicy.measures
      .filter((row) => row.status === "not_affected")
      .map((row) => ({
        id: row.id,
        name: nameOf(row),
        label: labelOf(row),
        color: colorOf(row),
        reason: row.noteKind === "employer_cost" ? row.note : outOfForceReason(measureOf(row), year, budgetYear),
        about: measureOf(row)?.description ?? null,
      })),
    // Notes on a measure's figure: an employer cost always, "if received"
    // where the household gets the amount, and an assumption where the
    // figure rests on it
    notes: byPolicy.measures
      .filter(
        (row) =>
          row.note &&
          (row.noteKind === "employer_cost" ||
            ((row.noteKind === "if_received" || row.noteKind === "assumption") && row.change !== 0)),
      )
      .map((row) => ({ id: row.id, name: nameOf(row), kind: row.noteKind, text: row.note })),
    underAPound: rows.filter((row) => row.rounded === 0 && row.id !== "interaction").map((row) => row.name),
  };
}

// A table row's change is a bar's when they are the same to within the
// API's rounding: it rounds each net income and each programme to the
// penny, so the same amount can differ by a penny or two between them
const SAME_CHANGE = 0.025;

/**
 * Whole pounds for the change column that add up to `total` (largest
 * remainder, as the bars), with each row whose change is one policy bar's
 * change (the same measure-driven amount, to within the API's
 * penny rounding) shown as that
 * bar's whole pounds, so the table and the bars never disagree on it. Each
 * bar pins one row at most. Falls back to plain consistent rounding if the
 * pinned rows leave the rest unable to reach the total.
 *
 * @param {number[]} values - The rows' changes
 * @param {number} total - The headline change, as the tile shows it
 * @param {Array<{change: number, rounded: number}>} [bars] - policyRows(...).all
 * @returns {number[]}
 */
export function pinnedRound(values, total, bars = []) {
  const pins = values.map(() => null);
  const used = new Set();
  values.forEach((value, index) => {
    if (Math.abs(value) < SAME_CHANGE) return;
    const bar = bars.findIndex(
      (row, barIndex) =>
        !used.has(barIndex) && row.id !== "interaction" && Math.abs(row.change - value) < SAME_CHANGE,
    );
    if (bar >= 0) {
      used.add(bar);
      pins[index] = bars[bar].rounded;
    }
  });
  const free = values.map((_, index) => index).filter((index) => pins[index] === null);
  const pinnedSum = pins.reduce((sum, pin) => sum + (pin ?? 0), 0);
  const rest = consistentRound(
    free.map((index) => values[index]),
    Math.round(total) - pinnedSum,
  );
  const out = pins.slice();
  free.forEach((index, i) => {
    out[index] = rest[i];
  });
  const sum = out.reduce((acc, value) => acc + value, 0);
  return sum === Math.round(total) ? out : consistentRound(values, total);
}

// Rows whose figure a reader knows from elsewhere (their own council tax
// bill): the table keeps that whole-pound figure rather than nudging it by
// £1 to make its column add up.
export const STATED_ELSEWHERE = new Set(["council_tax"]);

/**
 * The before column's whole pounds (consistentRound to `total`), with each
 * row in STATED_ELSEWHERE at its own rounding and the others adding up to
 * the rest; plain consistent rounding if they then cannot.
 */
export function pinnedBefore(rows, total) {
  const values = rows.map((row) => row.before);
  // Rounded as money() rounds a positive amount: half away from zero, so a
  // negated row at an exact 50p (−£2,628.50) is −£2,629, not −£2,628
  const pinned = rows.map((row) =>
    STATED_ELSEWHERE.has(row.id) ? Math.sign(row.before) * Math.round(Math.abs(row.before)) || 0 : null,
  );
  const free = values.map((_, index) => index).filter((index) => pinned[index] === null);
  if (free.length === values.length || free.length === 0) return consistentRound(values, total);
  const pinnedSum = pinned.reduce((sum, pin) => sum + (pin ?? 0), 0);
  const freeValues = free.map((index) => values[index]);
  const rest = Math.round(total) - pinnedSum;
  // Only when the free rows already sum to the rest within £1, as
  // consistentRound assumes
  if (Math.abs(freeValues.reduce((sum, value) => sum + value, 0) - rest) > 1) {
    return consistentRound(values, total);
  }
  const rounded = consistentRound(freeValues, rest);
  const out = pinned.slice();
  free.forEach((index, i) => {
    out[index] = rounded[i];
  });
  return out;
}

/**
 * The whole pounds the programme table shows, as `shown: {before, after,
 * change}` on each row and part. The before column adds up to the before
 * tile and the change column to the change tile (consistentRound; the
 * change pinned to the policy bars by `pinnedRound`), and each row's after
 * is its before plus its change, so the after column adds up to the after
 * tile and no row's figures contradict each other. A row's parts add up to
 * the row where their amounts do (income tax's), else round on their own.
 *
 * @param {ReturnType<typeof programmeGroups>} groups
 * @param {{before: number, after: number, change: number}} totals - headlineTotals
 * @param {Array<{change: number, rounded: number}>} [bars] - policyRows(...).all
 */
export function roundProgrammeGroups(groups, totals, bars = []) {
  const shown = (before, change) => ({ before, change, after: before + change });
  const parts = (children, parent) => {
    if (children.length === 0) return [];
    const fits = (side) =>
      Math.abs(children.reduce((sum, child) => sum + child[side], 0) - parent.raw[side]) < 1;
    const before = fits("before")
      ? consistentRound(
          children.map((child) => child.before),
          parent.shown.before,
        )
      : children.map((child) => Math.round(child.before));
    const change = fits("change")
      ? consistentRound(
          children.map((child) => child.change),
          parent.shown.change,
        )
      : children.map((child) => Math.round(child.change));
    return children.map((child, index) => ({ ...child, shown: shown(before[index], change[index]) }));
  };
  const rows = groups.flatMap((group) => group.rows);
  const before = pinnedBefore(rows, totals.before);
  const change = pinnedRound(
    rows.map((row) => row.change),
    totals.change,
    bars,
  );
  const byId = new Map(rows.map((row, index) => [row.id, shown(before[index], change[index])]));
  return groups.map((group) => ({
    ...group,
    rows: group.rows.map((row) => {
      const rowShown = byId.get(row.id);
      return {
        ...row,
        shown: rowShown,
        children: parts(row.children, { raw: row, shown: rowShown }),
      };
    }),
  }));
}

/**
 * Each group's whole pounds: the sum of its rows' shown figures, so the
 * top rows add up to net income.
 *
 * @param {ReturnType<typeof roundProgrammeGroups>} groups
 */
export function groupTotals(groups) {
  return groups.map((group) => {
    const sum = (side) => group.rows.reduce((acc, row) => acc + row.shown[side], 0);
    return { ...group, shown: { before: sum("before"), after: sum("after"), change: sum("change") } };
  });
}

/** The sweep's points: salary, net income before and after, and the change. */
export function sweepPoints(sweep) {
  return sweep?.points ?? [];
}

/**
 * Marginal tax rates between sweep points, as the API works them out:
 * 1 − Δnet / Δearnings, before and after, on each step from one point to
 * the next (plotted at its start).
 */
export function marginalRates(sweep) {
  return sweep?.rates ?? [];
}

/** The marginal rate on the step that holds `income`. */
export function rateAt(rates, income) {
  if (!rates.length) return null;
  return rates.find((rate) => income >= rate.income && income < rate.to) ?? rates[rates.length - 1];
}

/**
 * The marginal rate as money, to follow it in one sentence: "of your next
 * £1,000 you keep £720 instead of £700", from the rates over the next £200
 * (the API's own step), said once when they round to the same pounds. A
 * rate over 200% is a cliff (net income falls by more than the £200
 * earned), which a £1,000 multiple would overstate, so the sentence is
 * then about the next £200 itself. A keep below zero is a loss: "you lose
 * £X". With `first` (no earnings yet) the sum is the first £200 and the
 * sentence has already said so: "you keep £200 instead of £166". Null
 * without both rates.
 */
export function keepClause(before, after, { first = false } = {}) {
  if (before === null || before === undefined || after === null || after === undefined) return null;
  // With no earnings yet, the API's rate is over the first £200 only: say
  // that, not a wider sum it may not hold for
  const unit = first || before > 2 || after > 2 ? 200 : 1000;
  const kept = (rate) => Math.round(unit * (1 - rate));
  const [was, now] = [kept(before), kept(after)];
  const lead = first ? "you" : `of your next ${money(unit)} you`;
  const verb = (amount) => (amount < 0 ? "lose" : "keep");
  if (was === now) return `${lead} ${verb(now)} ${money(Math.abs(now))}`;
  // "keep £450 instead of £380"; across a sign, "keep £450 instead of losing £50"
  const other =
    verb(was) === verb(now) ? money(Math.abs(was)) : `${was < 0 ? "losing" : "keeping"} ${money(Math.abs(was))}`;
  return `${lead} ${verb(now)} ${money(Math.abs(now))} instead of ${other}`;
}

/**
 * The marginal rate card's one sentence: the rate under current law and
 * with the policies, then the rate as money. "On your first £200 of
 * earnings, your marginal tax rate falls from 17% to 0%, so you keep £200
 * instead of £166." With earnings: "At £34,192 your marginal tax rate
 * rises from 62% to 65%, so of your next £1,000 you keep £350 instead of
 * £380." Rates that round to the same whole percent "stay at" it. Keep
 * rates (the API's own, over the next £200) are optional.
 */
export function marginalRateSentence({ salary, before, after, keepBefore = null, keepAfter = null }) {
  const first = salary === 0;
  const pct = (value) => Math.round(value * 100);
  const [was, now] = [pct(before), pct(after)];
  const lead = first ? "On your first £200 of earnings, your" : `At ${money(salary)} your`;
  const move = was === now ? `stays at ${now}%` : `${now > was ? "rises" : "falls"} from ${was}% to ${now}%`;
  const keep = keepClause(keepBefore, keepAfter, { first });
  return `${lead} marginal tax rate ${move}${keep ? `, so ${keep}` : ""}.`;
}

/**
 * Steps where net income after the policies falls as salary rises by more
 * than `threshold` pounds: [{from, to, drop}].
 */
export function netIncomeDrops(points, threshold = 100) {
  const drops = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const drop = points[i].after - points[i + 1].after;
    if (drop > threshold) drops.push({ from: points[i].income, to: points[i + 1].income, drop });
  }
  return drops;
}
