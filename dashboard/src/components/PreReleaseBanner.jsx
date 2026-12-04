import { isReleased } from "../lib/release.mjs";
import results from "../../public/data/results.json";

// The banner on every view. A drill build (NEXT_PUBLIC_MOCK set at build
// time) says MOCK first, as every drill rubric checks; otherwise it is the
// pre-release notice: the template's while results.json holds placeholders,
// the results' own once it holds a model run that is not released yet. It
// is the page's one statement of either. A released build
// (src/lib/release.mjs) has no banner.
export const PRE_RELEASE_TEXT =
  "Pre-release template — placeholder figures. Not a costing of the Scottish Budget 2027-28.";
export const PRE_RELEASE_RESULTS_TEXT = "Pre-release preview: figures under review, not yet published.";
export const MOCK_TEXT =
  "MOCK — drill figures from a mock statement, not the Scottish Budget 2027-28. Not for publication.";

export function bannerText(mock = process.env.NEXT_PUBLIC_MOCK, placeholder = results.meta?.placeholder !== false) {
  if (mock && mock !== "0") return MOCK_TEXT;
  return placeholder ? PRE_RELEASE_TEXT : PRE_RELEASE_RESULTS_TEXT;
}

export default function PreReleaseBanner({ released = isReleased() } = {}) {
  if (released) return null;
  return (
    <div className="pre-release-banner" role="status" data-testid="pre-release-banner">
      {bannerText()}
    </div>
  );
}
