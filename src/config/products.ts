// Fictional ClearPath rate sheet. Every rate-dependent rule and every precedent
// hash is keyed to RATE_SHEET_VERSION, so bumping it invalidates old approvals.

export const RATE_SHEET_VERSION = "2026-12-01";
export const RATE_SHEET_EFFECTIVE_DATE = "2026-12-01";

export const PRODUCTS = ["personal_loan", "credit_card", "mortgage_prequal"] as const;
export type Product = (typeof PRODUCTS)[number];

export const CHANNELS = [
  "email",
  "sms",
  "social",
  "display",
  "search",
  "landing_page",
  "affiliate_page",
] as const;
export type Channel = (typeof CHANNELS)[number];

// Channels whose copy is similar enough that an approved sentence can be reused.
export const CHANNEL_GROUPS = {
  email: "email",
  sms: "sms",
  social: "ads",
  display: "ads",
  search: "ads",
  landing_page: "web",
  affiliate_page: "web",
} as const satisfies Record<Channel, string>;
export type ChannelGroup = (typeof CHANNEL_GROUPS)[Channel];

export const SUBMITTER_TYPES = ["in_house", "affiliate_manager"] as const;
export type SubmitterType = (typeof SUBMITTER_TYPES)[number];

export const RATE_SHEET = {
  personal_loan: {
    aprMin: 8.99,
    aprMax: 35.99,
    termMonths: [24, 60],
    amount: [2000, 40000],
  },
  credit_card: {
    name: "ClearPath Rewards Card",
    purchaseAprMin: 20.24,
    purchaseAprMax: 29.24,
    variable: true,
    intro: { apr: 0, months: 12, appliesTo: "purchases" },
    annualFee: 0,
  },
  mortgage_prequal: {
    nmlsId: "1234567",
  },
} as const;

export const COMPANY = {
  legalName: "ClearPath Financial, LLC",
  shortName: "ClearPath",
  postalAddress: "100 Example St, Suite 200, Austin, TX 78701",
} as const;

export const PRODUCT_LABELS: Record<Product, string> = {
  personal_loan: "Personal loan",
  credit_card: "Credit card",
  mortgage_prequal: "Mortgage prequalification",
};

export const CHANNEL_LABELS: Record<Channel, string> = {
  email: "Email",
  sms: "SMS",
  social: "Social",
  display: "Display ad",
  search: "Search ad",
  landing_page: "Landing page",
  affiliate_page: "Affiliate page",
};
