/**
 * An amount in £bn. Under £5m it is shown in £m, so a small measure never
 * reads "£0.00bn" (the Scottish Child Payment under-one premium, about £3m,
 * would otherwise).
 */
export function formatBn(value) {
  if (value === null || value === undefined) return "–";
  const sign = value < 0 ? "−" : value > 0 ? "+" : "";
  const abs = Math.abs(value);
  if (abs > 0 && abs < 0.005) return `${sign}£${Math.round(abs * 1000)}m`;
  return `${sign}£${abs.toFixed(2)}bn`;
}

export function formatGbp(value) {
  if (value === null || value === undefined) return "withheld";
  const sign = value < 0 ? "−" : "";
  return `${sign}£${Math.abs(Math.round(value)).toLocaleString("en-GB")}`;
}

/** A change in £, with its sign. */
export function formatChangeGbp(value) {
  if (value === null || value === undefined) return "withheld";
  const sign = value < 0 ? "−" : value > 0 ? "+" : "";
  return `${sign}£${Math.abs(Math.round(value)).toLocaleString("en-GB")}`;
}

/** A percentage given in per cent (0.25 means 0.25%). */
export function formatPct(value, digits = 2) {
  if (value === null || value === undefined) return "withheld";
  const sign = value < 0 ? "−" : value > 0 ? "+" : "";
  return `${sign}${Math.abs(value).toFixed(digits)}%`;
}

/** A count of people, or "withheld" when its figure is withheld. */
export function formatCount(value) {
  if (value === null || value === undefined) return "withheld";
  return value.toLocaleString("en-GB");
}

/** A share between 0 and 1 as a percentage. */
export function formatShare(value) {
  if (value === null || value === undefined) return "–";
  return `${(value * 100).toFixed(1)}%`;
}

export function toCsv(rows) {
  if (!rows.length) return "";
  const keys = Object.keys(rows[0]);
  const cell = (v) => (v === null || v === undefined ? "" : String(v).includes(",") ? `"${v}"` : String(v));
  return [keys.join(","), ...rows.map((r) => keys.map((k) => cell(r[k])).join(","))].join("\n");
}
