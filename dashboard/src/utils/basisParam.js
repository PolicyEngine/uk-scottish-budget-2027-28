// Before or after housing costs, as a choice two cards of one view share
// and the address keeps: after housing costs is the default and has no
// parameter; before housing costs is ?<param>=bhc (?poverty=bhc on Poverty,
// ?living=bhc on Living standards).
import { useCallback, useState } from "react";

/** The basis the address asks for: "bhc" when ?<param>=bhc, else "ahc". */
export function readBasis(param) {
  if (typeof window === "undefined") return "ahc";
  return new URLSearchParams(window.location.search).get(param) === "bhc" ? "bhc" : "ahc";
}

/** Keep the basis in the address when it is not the default. */
export function writeBasis(param, value) {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  if (value === "bhc") params.set(param, value);
  else params.delete(param);
  const search = params.toString();
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`);
}

/** [basis, setBasis]: read from the address once, written back on each change. */
export function useBasisParam(param) {
  const [basis, setBasis] = useState(() => readBasis(param));
  const change = useCallback(
    (value) => {
      setBasis(value);
      writeBasis(param, value);
    },
    [param],
  );
  return [basis, change];
}
