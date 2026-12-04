// Measures shown with the example households and in the charts, read from
// results.json (registry fields), never from a hard-coded list.

const WITH_FIGURES = new Set(["placeholder", "provisional", "published"]);

/** Measures the example households include: in the calculator, with
 * figures in this file or held from the population results only (status
 * "held"), and in force by the Budget year (one paid before it, in a year
 * the reader can choose, is included). A measure in the final file
 * that is not signed off keeps the status "provisional" but has no figures
 * (budgetary_impact null), and the pipeline leaves it out of the household
 * rows, so it is left out here too. */
export function calculatorMeasures(measures, budgetYear = null) {
  return measures.filter(
    (m) =>
      m.calculator &&
      (m.status === "held" || (WITH_FIGURES.has(m.status) && Array.isArray(m.budgetary_impact))) &&
      (!m.first_year || (budgetYear !== null && m.first_year <= budgetYear)),
  );
}

/** Measures that have figures to chart, from the same catalogue. */
export function chartedMeasures(measures) {
  return measures.filter((m) => Array.isArray(m.budgetary_impact));
}
