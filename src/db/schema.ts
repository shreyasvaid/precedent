import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { CHANNELS, PRODUCTS, SUBMITTER_TYPES } from "@/config/products";

// Postgres bytea <-> Node Buffer, for uploaded creatives (capped at ~1 MB).
const bytea = customType<{ data: Buffer }>({
  dataType() {
    return "bytea";
  },
});

const id = () => integer().primaryKey().generatedAlwaysAsIdentity();
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

export const ROLES = ["submitter", "reviewer"] as const;
export const ASSET_STATUSES = ["draft", "in_review", "changes_requested", "approved"] as const;
export const RISK_LEVELS = ["low", "medium", "high"] as const;
export const SEVERITIES = ["blocker", "major", "minor"] as const;
export const CLAIM_MATCHES = ["matched", "numbers_changed", "new"] as const;
export const REVIEWER_STATUSES = ["open", "accepted", "dismissed"] as const;
export const DECISIONS = ["approved", "changes_requested"] as const;
export const TEXT_SOURCES = ["pasted", "extracted", "extracted_edited"] as const;
// pending: queued after the fixed check; running: a request is in flight;
// ok / unavailable: finished; skipped: the AI pass is switched off.
export const LLM_STATUSES = ["pending", "running", "ok", "unavailable", "skipped"] as const;

export const users = pgTable("users", {
  id: id(),
  name: text().notNull(),
  role: text({ enum: ROLES }).notNull(),
  submitterType: text({ enum: SUBMITTER_TYPES }),
  title: text(), // job title shown on the persona picker
  affiliatePartners: text().array(), // partners an affiliate manager submits for
});

export const assets = pgTable(
  "assets",
  {
    id: id(),
    title: text().notNull(),
    product: text({ enum: PRODUCTS }).notNull(),
    channel: text({ enum: CHANNELS }).notNull(),
    submitterId: integer()
      .notNull()
      .references(() => users.id),
    affiliatePartner: text(),
    status: text({ enum: ASSET_STATUSES }).notNull().default("draft"),
    riskLevel: text({ enum: RISK_LEVELS }).notNull().default("low"),
    fastLane: boolean().notNull().default(false),
    hasUpdateForSubmitter: boolean().notNull().default(false),
    // When it entered the review queue (latest submission); drives queue age.
    submittedAt: timestamp({ withTimezone: true }),
    // Optional go-live date from the submitter; pulls the review deadline in.
    launchDate: date({ mode: "string" }),
    // The reviewer working on it, so two analysts don't review the same item.
    claimedBy: integer().references(() => users.id),
    claimedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.status), index().on(t.submitterId)],
);

export const versions = pgTable(
  "versions",
  {
    id: id(),
    assetId: integer()
      .notNull()
      .references(() => assets.id),
    versionNo: integer().notNull(),
    contentText: text().notNull(),
    // sha256 over the text and (if present) the image bytes, so an approval
    // binds to the exact creative.
    contentHash: text().notNull(),
    imageData: bytea(),
    imageMime: text(),
    // Text read from the image, kept so every re-check can compare the reviewed
    // text with what the image actually says (no new model call).
    imageText: text(),
    textSource: text({ enum: TEXT_SOURCES }).notNull().default("pasted"),
    // Fingerprint of the version's sentences in order (see sequenceHash). Fast lane
    // requires it to equal the fingerprint of an approved version.
    sequenceHash: text(),
    // Null while the submitter is still editing; set when sent for review.
    // A submitted version is frozen: edits after "request changes" create a new one.
    submittedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.assetId, t.versionNo)],
);

export const claims = pgTable(
  "claims",
  {
    id: id(),
    versionId: integer()
      .notNull()
      .references(() => versions.id),
    idx: integer().notNull(),
    spanStart: integer().notNull(),
    spanEnd: integer().notNull(),
    text: text().notNull(),
    exactHash: text().notNull(),
    templateHash: text().notNull(),
    match: text({ enum: CLAIM_MATCHES }).notNull(),
    precedentId: integer().references(() => precedents.id),
  },
  (t) => [index().on(t.versionId)],
);

export const findings = pgTable(
  "findings",
  {
    id: id(),
    versionId: integer()
      .notNull()
      .references(() => versions.id),
    ruleId: text().notNull(),
    source: text({ enum: ["fixed", "llm"] }).notNull(),
    severity: text({ enum: SEVERITIES }).notNull(),
    // Null span = document-level finding (e.g. "no unsubscribe link anywhere").
    spanStart: integer(),
    spanEnd: integer(),
    quote: text(),
    explanation: text().notNull(),
    suggestedFix: text(),
    confidence: real(),
    reviewerStatus: text({ enum: REVIEWER_STATUSES }).notNull().default("open"),
    dismissReason: text(),
  },
  (t) => [index().on(t.versionId)],
);

export const checkRuns = pgTable("check_runs", {
  id: id(),
  versionId: integer()
    .notNull()
    .references(() => versions.id),
  llmStatus: text({ enum: LLM_STATUSES }).notNull(),
  model: text(),
  promptVersion: text(),
  latencyMs: integer(),
  unanchoredDropped: integer().notNull().default(0),
  // Why the AI pass didn't finish (shown to users as a fixed message, never raw).
  error: text({ enum: ["timeout", "rate_limited", "invalid_response", "provider_error", "budget_exhausted"] }),
  startedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
});

// When a reviewer first opened a version; feeds "minutes to decision".
export const reviewOpens = pgTable(
  "review_opens",
  {
    id: id(),
    assetId: integer()
      .notNull()
      .references(() => assets.id),
    versionId: integer()
      .notNull()
      .references(() => versions.id),
    reviewerId: integer()
      .notNull()
      .references(() => users.id),
    openedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  // Only the first open per reviewer per version is kept.
  (t) => [uniqueIndex().on(t.versionId, t.reviewerId)],
);

export const decisions = pgTable(
  "decisions",
  {
    id: id(),
    assetId: integer()
      .notNull()
      .references(() => assets.id),
    versionId: integer()
      .notNull()
      .references(() => versions.id),
    contentHash: text().notNull(),
    reviewerId: integer()
      .notNull()
      .references(() => users.id),
    decision: text({ enum: DECISIONS }).notNull(),
    note: text(),
    createdAt: createdAt(),
  },
  // A submitted version gets exactly one decision; resubmitting creates a new version.
  (t) => [uniqueIndex().on(t.versionId), index().on(t.assetId)],
);

export const precedents = pgTable(
  "precedents",
  {
    id: id(),
    exactHash: text().notNull(),
    templateHash: text().notNull(),
    product: text({ enum: PRODUCTS }).notNull(),
    channelGroup: text().notNull(),
    rateSheetVersion: text().notNull(),
    exampleText: text().notNull(),
    // Where the precedent came from: a reviewer's approval of an asset, or an
    // import of copy approved before this tool existed (e.g. the Excel tracker).
    origin: text({ enum: ["decision", "import"] }).notNull().default("decision"),
    sourceDecisionId: integer().references(() => decisions.id),
    sourceAssetId: integer().references(() => assets.id),
    importNote: text(), // for imports: where the approval is recorded, e.g. "Tracker row 214"
    approvedBy: integer()
      .notNull()
      .references(() => users.id),
    approvedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp({ withTimezone: true }),
    revokedBy: integer().references(() => users.id),
    revokeReason: text(),
  },
  (t) => [
    // At most one live precedent per exact sentence.
    uniqueIndex("precedents_live_exact_hash")
      .on(t.exactHash)
      .where(sql`${t.revokedAt} is null`),
    index().on(t.templateHash),
  ],
);

// Append-only: UPDATE/DELETE are rejected by a trigger (see the custom migration).
export const auditEvents = pgTable(
  "audit_events",
  {
    id: id(),
    assetId: integer().references(() => assets.id),
    actorId: integer().references(() => users.id),
    type: text().notNull(),
    payload: jsonb().notNull().default({}),
    // Hash chain, filled by a BEFORE INSERT trigger (drizzle/0008): the previous
    // event's hash, this event's hash, and when it was linked into the chain.
    prevHash: text(),
    hash: text(),
    chainedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.assetId)],
);

// Notifications: what would be emailed. The demo has no mail provider, so each
// persona reads them in an in-app inbox; production would send the same rows
// through an email or Slack provider.
export const NOTIFICATION_KINDS = ["changes_requested", "approved", "resubmitted"] as const;
export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    recipientId: integer()
      .notNull()
      .references(() => users.id),
    assetId: integer()
      .notNull()
      .references(() => assets.id),
    kind: text({ enum: NOTIFICATION_KINDS }).notNull(),
    subject: text().notNull(),
    body: text().notNull(),
    createdAt: createdAt(),
    readAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.recipientId, t.createdAt)],
);

export const llmCache = pgTable("llm_cache", {
  key: text().primaryKey(),
  response: jsonb().notNull(),
  createdAt: createdAt(),
});

// Keys look like 'ip:<ip>:<minute>', 'llm:<minute>', 'llm:day:<date>'.
export const rateLimits = pgTable("rate_limits", {
  key: text().primaryKey(),
  count: integer().notNull().default(0),
});
