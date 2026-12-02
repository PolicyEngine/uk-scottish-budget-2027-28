import MethodologyPage from "../components/methodology/MethodologyPage";
import { useOutlook } from "../components/outlook/outlookData";

/**
 * Methodology, in the Autumn Budget 2026 dashboard's layout: the contents
 * list beside the sections, each section's detail folded in topics
 * (components/methodology/MethodologyPage.jsx). Its measures are the
 * catalogue's, so the not-modelled lists follow the Policies tab's order.
 */
export default function MethodologyView({ data, catalogue }) {
  // The current-law outlook's file, if it exists, for the Pre-measures forecast section
  const outlook = useOutlook();
  return (
    <MethodologyPage
      meta={data.meta}
      measures={catalogue?.measures ?? data.measures}
      outlook={outlook.status === "ready" ? outlook.doc : null}
    />
  );
}
