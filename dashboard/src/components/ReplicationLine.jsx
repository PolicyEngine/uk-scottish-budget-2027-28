import { Github, Package } from "lucide-react";

/**
 * The links behind the About drawer's "Built with" list (OverviewDrawer):
 * the repository, and the policyengine.py release results.json names
 * (meta.policyengine), its entry left out when unknown. As on the Autumn
 * Budget 2026 dashboard (components/ReplicationLine.jsx there).
 */
export const REPO = "PolicyEngine/uk-scottish-budget-2027-28";

/** The chips' links: the code, then the package release when its version is known. */
export function replicationLinks({ policyengine } = {}) {
  const links = [
    {
      key: "code",
      label: "replication code",
      title: `${REPO} on GitHub`,
      href: `https://github.com/${REPO}`,
      Icon: Github,
    },
  ];
  if (policyengine) {
    links.push({
      key: "package",
      label: `policyengine.py ${policyengine}`,
      title: `policyengine.py ${policyengine} on PyPI`,
      href: `https://pypi.org/project/policyengine/${encodeURIComponent(policyengine)}/`,
      Icon: Package,
    });
  }
  return links;
}
