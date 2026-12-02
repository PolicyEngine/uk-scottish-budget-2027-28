import { EXTERNAL, SOURCES } from "../utils/sources";

/**
 * The forecast every run uses, as results.json names it (meta.forecast:
 * {vintage, source_url}): "OBR EFO October 2026" reads "the OBR's Economic
 * and fiscal outlook, October 2026"; any other vintage as written. So a
 * change of forecast on the day changes every mention with the file.
 */
export function forecastLabel(forecast) {
  const vintage = forecast?.vintage ?? "";
  const obr = vintage.match(/^OBR EFO (.+)$/);
  if (obr) return `OBR’s Economic and fiscal outlook, ${obr[1]}`;
  return vintage || SOURCES.obr_efo_current.label;
}

/**
 * The forecast's page: the file's address, else the source list's for the
 * OBR's October 2026 outlook only; another forecast with no address has no
 * link rather than the wrong one.
 */
export function forecastHref(forecast) {
  if (forecast?.source_url) return forecast.source_url;
  if (!forecast?.vintage || forecast.vintage === "OBR EFO October 2026") return SOURCES.obr_efo_current.url;
  return null;
}

/** A link to the forecast's page, opened in a new tab (and says so to a screen reader); `children` is its text. */
export default function ForecastLink({ forecast, children }) {
  const href = forecastHref(forecast);
  const text = children ?? forecastLabel(forecast);
  if (!href) return <>{text}</>;
  return (
    <a href={href} {...EXTERNAL}>
      {text}
      <span className="policy-sr-only"> (opens in a new tab)</span>
    </a>
  );
}
