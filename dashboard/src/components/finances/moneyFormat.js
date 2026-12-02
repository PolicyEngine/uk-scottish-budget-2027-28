// Ported from the Autumn Budget 2026 dashboard (PolicyEngine/uk-autumn-budget-
// dashboard-2026, src/utils/moneyFormat.js); its examples rewritten as
// placeholders (£Xm), so no figure of that Budget is carried over. Kept in
// finances/ until the other ported views share it from components/.
// Amounts in £bn as the costings cards show them (official costings
// comparison, revenue tile and tooltip, the policy cards' official
// costing): under £1bn in £m, to the nearest £1m, as the Scottish Fiscal
// Commission publishes its costings (an amount in £m, never "£0.0bn",
// which would read as no effect); from £1bn in £bn with one decimal (or
// `decimals`). The Autumn Budget dashboard rounded to the nearest £5m, as
// the OBR does; at Scottish sizes that made distinct costings read alike.
// A real zero is "£0". A true minus sign throughout.

const MINUS = "−";
const isValue = (value) => typeof value === "number" && Number.isFinite(value);
const roundTo = (value, decimals) => Math.round(value * 10 ** decimals) / 10 ** decimals;

/**
 * The amount as shown, in £bn: to the nearest £1m under £1bn, else to
 * `decimals` of a £bn. Null without a value.
 */
export function shownBn(value, decimals = 1) {
  if (!isValue(value)) return null;
  if (value === 0) return 0;
  const millions = Math.round(value * 1000) / 1000;
  if (Math.abs(millions) < 1) return millions;
  return roundTo(value, decimals);
}

function words(rounded, decimals, sign) {
  if (rounded === 0) return "£0";
  const abs = Math.abs(rounded);
  if (abs < 1) return `${sign}£${Math.round(abs * 1000)}m`;
  return `${sign}£${abs.toFixed(decimals)}bn`;
}

/** −£Xm / −£X.Ybn / £0; "" without a value. An amount under £0.5m that is not zero reads "under £1m". */
export function formatBnOrM(value, decimals = 1) {
  if (!isValue(value)) return "";
  const rounded = shownBn(value, decimals);
  if (rounded === 0 && value !== 0) return `${value < 0 ? MINUS : ""}under £1m`;
  return words(rounded, decimals, rounded < 0 ? MINUS : "");
}

/** A difference of two shown amounts, always signed: +£Xm / −£X.Ybn / £0. "—" without a value. */
export function formatSignedBnOrM(value, decimals = 1) {
  if (!isValue(value)) return "—";
  // Already a difference of shown amounts: only float noise to clear
  const rounded = Math.abs(value) < 1 ? Math.round(value * 1000) / 1000 : roundTo(value, decimals);
  return words(rounded, decimals, rounded < 0 ? MINUS : "+");
}

/**
 * An axis tick in £ million, from an amount in £bn: £0, £50m, −£150m,
 * £0.5m. Scottish measures run from under £1m to a few hundred £m, so an
 * axis in £bn read "£0.05bn" and "−£0.0015bn" (María Juaristi, 2 December
 * 2026). Whole millions carry no decimals; a finer tick keeps what it needs.
 */
export function formatMillionsTick(valueBn) {
  if (!isValue(valueBn)) return "";
  // To the nearest £1,000, which clears float residue from the axis steps
  const millions = Math.round(valueBn * 1e6) / 1e3;
  if (millions === 0) return "£0";
  const abs = Math.abs(millions);
  const text = Number.isInteger(abs) ? abs.toLocaleString("en-GB") : String(parseFloat(abs.toFixed(3)));
  return `${millions < 0 ? MINUS : ""}£${text}m`;
}
