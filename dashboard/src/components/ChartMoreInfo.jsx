import Disclosure from "./Disclosure";
import "./ChartMoreInfo.css";
import InfoSections, { hasInfo, infoPreview, nestedItem } from "./InfoSections";
import { PolicyLink } from "../utils/methodLink";
import { shortNameOf } from "../utils/policyDetails";
import { yearLabel } from "../utils/displayYears";

/** The one name of every chart card's disclosure. */
export const ABOUT_THIS_CHART = "About this chart";

/**
 * The selected measures with no figure in the year shown, as one caveat in
 * a card's "About this chart" (nestedItem): a lead line, then one measure
 * a bullet, its short name (a link to its card on the Policies tab) and
 * why ("from 2028-29", "withheld"). One measure reads as one line. As on
 * the Autumn Budget 2026 dashboard, less its employer-cost case.
 */
export function zeroMeasuresItem({ zero, year, period }) {
  return nestedItem(
    <>No effect on household incomes {period ?? `in ${yearLabel(year)}`}:</>,
    zero.map((member) => (
      <span key={member.id} data-zero-measure={member.id}>
        <PolicyLink id={member.id}>{shortNameOf(member)}</PolicyLink>
        {member.reason ? `: ${member.reason}` : ""}
      </span>
    )),
    "zero-measures",
  );
}

/**
 * A chart card's "About this chart", at the foot of the card: the page's
 * one disclosure (Disclosure), closed by default, with a one-line preview
 * of what is inside. Its content is `info`, in the fixed sections of
 * InfoSections; the selected measures with no effect in the year shown
 * (`members` marked `muted`, each with a `reason`) join the caveats.
 * Nothing when it would be empty.
 *
 * @param {{info?: import("./InfoSections").ChartInfo, members?: Array<{id: string, name: string, muted: boolean, reason?: string}>, year?: number, period?: string}} props
 */
function ChartMoreInfo({ info = {}, members = [], year, period, children }) {
  // Cards not yet given sections: their notes, as "What it shows"
  const legacy = (Array.isArray(children) ? children : [children]).filter(Boolean);
  const zero = members.filter((member) => member.muted);
  const full = {
    ...info,
    shows: info.shows ?? (legacy.length ? <span className="chart-more-info-legacy">{legacy}</span> : null),
    caveats: [...(info.caveats || []), zero.length > 0 && zeroMeasuresItem({ zero, year, period })],
  };
  if (!hasInfo(full)) return null;
  return (
    <Disclosure inCard title={ABOUT_THIS_CHART} className="chart-more-info" preview={infoPreview(full)}>
      <InfoSections info={full} />
    </Disclosure>
  );
}

export default ChartMoreInfo;
