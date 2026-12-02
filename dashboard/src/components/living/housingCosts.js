// Before or after housing costs, as Living standards' cards offer it.
export const BASES = [
  { value: "ahc", label: "After housing costs", summary: "After housing costs" },
  { value: "bhc", label: "Before housing costs", summary: "Before housing costs" },
];

export const basisLabel = (basis) => BASES.find((b) => b.value === basis)?.label ?? basis;
