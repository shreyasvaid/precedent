// The demo personas. Real auth is out of scope: anyone can pick any persona.
// Roles are still enforced on the server for whichever persona is picked.
export const DEMO_USERS = [
  { name: "Maya Chen", title: "Growth marketer", role: "submitter", submitterType: "in_house", affiliatePartners: null },
  { name: "Diego Alvarez", title: "Lifecycle marketer", role: "submitter", submitterType: "in_house", affiliatePartners: null },
  {
    name: "Priya Nair",
    title: "Affiliate manager",
    role: "submitter",
    submitterType: "affiliate_manager",
    affiliatePartners: ["RateCompare Hub", "LoanFinder Daily"],
  },
  { name: "Jordan Lee", title: "Compliance analyst", role: "reviewer", submitterType: null, affiliatePartners: null },
  { name: "Sam Okafor", title: "Compliance analyst", role: "reviewer", submitterType: null, affiliatePartners: null },
] as const;
