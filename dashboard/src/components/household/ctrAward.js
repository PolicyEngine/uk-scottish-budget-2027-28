// A household's Council Tax Reduction award, as the form asks for it
// (María's review of #65): whether its council has awarded it the reduction
// for the home, and, optionally, the annual award from its bill. Only an
// amount the household gives is used: an average could exceed its whole bill.

/** Whether the household says it has been awarded Council Tax Reduction. */
export const isAwarded = (inputs) => inputs?.claims_council_tax_reduction === true;

/** Whether it gave the annual award (the field is optional). */
export const awardGiven = (inputs) => isAwarded(inputs) && String(inputs?.council_tax_reduction_award ?? "").trim() !== "";
