import MethodologyPage from "../components/methodology/MethodologyPage";

/**
 * Methodology, in the Autumn Budget 2026 dashboard's layout: the contents
 * list beside the sections, each section's detail folded in topics
 * (components/methodology/MethodologyPage.jsx). Its measures are the
 * catalogue's, so the not-modelled lists follow the Policies tab's order.
 */
export default function MethodologyView({ data, catalogue }) {
  return <MethodologyPage meta={data.meta} measures={catalogue?.measures ?? data.measures} />;
}
