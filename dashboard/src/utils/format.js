/**
 * An amount in £bn. Under £5m it is shown in £m, so a small measure never
 * reads "£0.00bn" (the Scottish Child Payment under-one premium, about £3m,
 * would otherwise).
 */
export function formatBn(value) {
  if (value === null || value === undefined) return "–";
  // To the nearest £1m first, so float residue (0.1 + 0.2 − 0.3) is zero.
  const rounded = Math.round(value * 1000) / 1000;
  const sign = rounded < 0 ? "−" : rounded > 0 ? "+" : "";
  const abs = Math.abs(rounded);
  if (abs > 0 && abs < 0.005) return `${sign}£${Math.round(abs * 1000)}m`;
  return `${sign}£${abs.toFixed(2)}bn`;
}

/** An axis tick in £bn, under a "£bn" label: never switches to £m. */
export function formatBnTick(value) {
  const rounded = Math.round(value * 1000) / 1000;
  const sign = rounded < 0 ? "−" : rounded > 0 ? "+" : "";
  const abs = Math.abs(rounded);
  const digits = abs > 0 && abs < 0.01 ? 3 : 2;
  return `${sign}£${abs.toFixed(digits)}bn`;
}

export function formatGbp(value) {
  if (value === null || value === undefined) return "withheld";
  const sign = value < 0 ? "−" : "";
  return `${sign}£${Math.abs(Math.round(value)).toLocaleString("en-GB")}`;
}

/** A change in £, with its sign. */
export function formatChangeGbp(value) {
  if (value === null || value === undefined) return "withheld";
  // Sign from the rounded pounds, so a 3p change reads "£0", not "+£0".
  const pounds = Math.round(value);
  const sign = pounds < 0 ? "−" : pounds > 0 ? "+" : "";
  return `${sign}£${Math.abs(pounds).toLocaleString("en-GB")}`;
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
