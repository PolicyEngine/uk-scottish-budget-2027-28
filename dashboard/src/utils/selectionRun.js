// Which rows a policy selection reads, in a table that does not add up
// across policies (results.json's gini_change, growth_effect and
// household_scatter): the Gini coefficient, growth by decile and a scatter
// of households cannot be summed over policies, so the page never adds one
// policy's rows to another's. Each such table has one set of rows per
// scored policy (`measure_id` its id) and one for all of them run together
// (`measure_id` "package"). A selection reads exactly one set:
//
// - one policy selected: that policy's own rows;
// - every scored policy selected: the package's rows;
// - anything else: no rows, and a short notice for the card.
//
// The idea is the Autumn Budget 2026 dashboard's (its
// utils/incomePosition.js distributionRunFor), without its published
// combined runs of part of the package: here only the whole package is run
// together.

export const PACKAGE_ID = "package";

/** Two or more policies selected, but not all of them. */
export const ONE_OR_ALL_NOTICE =
  "This chart shows one policy on its own or all of them together. Select one policy, or all of them.";

/** One policy selected, and the table has no rows of its own for it. */
export const NO_FIGURES_NOTICE = "This chart has no figures for this policy.";

/** Every policy selected, and the table has no rows for all of them together. */
export const NO_PACKAGE_NOTICE =
  "This chart has no figures for all the policies together. Select one policy to see its own.";

/** No policy selected. */
export const NONE_SELECTED_NOTICE = "Select one policy, or all of them, to see this chart.";

/** The policies with rows of their own in a table, in the order they first appear. */
export function scoredMeasureIds(rows) {
  const ids = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const id = row?.measure_id;
    if (id !== undefined && id !== null && id !== PACKAGE_ID && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * The rows a selection reads in a table that does not add up across
 * policies.
 *
 * @param {Array<{measure_id: string}>} rows - The table, every policy's rows and the package's
 * @param {string[]} selectedIds - The selected policies' ids
 * @param {{offered?: string[]}} [options] - `offered`: every policy the page
 *   offers in its Policies selector. A scored policy the page does not
 *   offer cannot be selected, so it is not asked for: the package is read
 *   once every scored policy that can be selected is. In a table that holds
 *   package rows and no policy's own, the package stands for all the
 *   policies offered.
 * @returns {{kind: "measure"|"package"|"none", measureId: string|null, rows: Array<Object>, notice: string|null}}
 *   `kind` "measure": one policy's own rows (`measureId` its id); "package":
 *   all scored policies together (`measureId` "package"); "none": no rows,
 *   with `notice` saying why in one line for the card.
 */
export function selectionRun(rows, selectedIds, { offered = [] } = {}) {
  const table = Array.isArray(rows) ? rows : [];
  const selected = [...new Set(selectedIds ?? [])];
  const none = (notice) => ({ kind: "none", measureId: null, rows: [], notice });
  if (selected.length === 0) return none(NONE_SELECTED_NOTICE);

  // One policy: its own rows, whether or not it is also the whole package
  if (selected.length === 1) {
    const own = table.filter((row) => row?.measure_id === selected[0]);
    if (own.length) return { kind: "measure", measureId: selected[0], rows: own, notice: null };
  }

  // Every scored policy: the package. A policy selected beside them that the
  // table does not score changes nothing: the package is still what is selected.
  const scored = scoredMeasureIds(table);
  const canSelect = [...new Set(offered)];
  const selectable = canSelect.length ? scored.filter((id) => canSelect.includes(id)) : scored;
  const inPackage = scored.length ? (selectable.length ? selectable : scored) : canSelect;
  const all = inPackage.length > 0 && inPackage.every((id) => selected.includes(id));
  if (all) {
    const together = table.filter((row) => row?.measure_id === PACKAGE_ID);
    if (together.length) return { kind: "package", measureId: PACKAGE_ID, rows: together, notice: null };
    return none(selected.length === 1 ? NO_FIGURES_NOTICE : NO_PACKAGE_NOTICE);
  }

  return none(selected.length === 1 ? NO_FIGURES_NOTICE : ONE_OR_ALL_NOTICE);
}
