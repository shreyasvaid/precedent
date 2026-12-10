// Precedent matching: split an asset into sentences ("claims"), fingerprint each
// one, and compare against sentences a human has already approved.
//
// Rule of thumb for this file: every offset refers to the ORIGINAL text.
// Normalized text is only ever used to compute hashes.

import { createHash } from "node:crypto";
import {
  CHANNEL_GROUPS,
  RATE_SHEET_VERSION,
  type Channel,
  type ChannelGroup,
  type Product,
} from "@/config/products";

export type Claim = {
  idx: number;
  start: number; // inclusive offset into the original text
  end: number; // exclusive
  text: string; // original text of the sentence
};

// Sentence boundary: whitespace after . ! or ?, or any run of line breaks.
// "8.99%" is safe because there's no whitespace after its period.
// Known limitation: "Inc. Apply" or "U.S. residents" split mid-sentence, but they
// split the same way every time, so hashing stays consistent.
const BOUNDARY = /(?<=[.!?])\s+|\n+/g;

export function segment(text: string): Claim[] {
  const claims: Claim[] = [];
  let pieceStart = 0;

  const pushPiece = (from: number, to: number) => {
    // Trim surrounding whitespace but keep offsets pointing at the original text.
    let start = from;
    let end = to;
    while (start < end && /\s/.test(text[start])) start++;
    while (end > start && /\s/.test(text[end - 1])) end--;
    if (end > start) {
      claims.push({ idx: claims.length, start, end, text: text.slice(start, end) });
    }
  };

  for (const match of text.matchAll(BOUNDARY)) {
    pushPiece(pieceStart, match.index);
    pieceStart = match.index + match[0].length;
  }
  pushPiece(pieceStart, text.length);
  return claims;
}

const ZERO_WIDTH = /[​-‍⁠﻿­]/g;
const NUMBER = /\d[\d,]*(?:\.\d+)?/g;

// Exact form: same words and same numbers.
// Note: NFKC turns a footnote "APR¹" into "APR1", which then counts as a number.
// That's conservative (it can only cause a miss, never a false match).
export function normalizeExact(sentence: string): string {
  return sentence.normalize("NFKC").replace(ZERO_WIDTH, "").toLowerCase().replace(/\s+/g, " ").trim();
}

// Template form: same words, numbers replaced by a slot.
export function normalizeTemplate(sentence: string): string {
  return normalizeExact(sentence).replace(NUMBER, "{n}");
}

export function extractNumbers(sentence: string): string[] {
  return normalizeExact(sentence).match(NUMBER) ?? [];
}

export function channelGroupOf(channel: Channel): ChannelGroup {
  return CHANNEL_GROUPS[channel];
}

export type ClaimKey = {
  product: Product;
  channelGroup: ChannelGroup;
  rateSheetVersion?: string;
};

// JSON.stringify gives unambiguous separators between the parts. The rate sheet
// version is part of the key, so a new rate sheet invalidates every precedent for
// that product, not just sentences that contain numbers.
function sha256(parts: string[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export function hashClaim(sentence: string, key: ClaimKey) {
  const version = key.rateSheetVersion ?? RATE_SHEET_VERSION;
  return {
    exactHash: sha256([key.product, key.channelGroup, version, normalizeExact(sentence)]),
    templateHash: sha256([key.product, key.channelGroup, version, normalizeTemplate(sentence)]),
  };
}

export type ClaimMatch = "matched" | "numbers_changed" | "new";

export type PrecedentRef = { id: number; exampleText: string };

// Lookups over live (non-revoked) precedents, keyed by hash. The caller loads
// these from the database; keeping this function pure makes it easy to test.
export type PrecedentIndex = {
  byExact: Map<string, PrecedentRef>;
  byTemplate: Map<string, PrecedentRef>;
};

export type MatchedClaim = Claim & {
  exactHash: string;
  templateHash: string;
  match: ClaimMatch;
  precedent: PrecedentRef | null;
};

export function matchClaims(text: string, key: ClaimKey, index: PrecedentIndex): MatchedClaim[] {
  return segment(text).map((claim) => {
    const { exactHash, templateHash } = hashClaim(claim.text, key);
    const exact = index.byExact.get(exactHash);
    if (exact) return { ...claim, exactHash, templateHash, match: "matched", precedent: exact };
    const template = index.byTemplate.get(templateHash);
    if (template) {
      return { ...claim, exactHash, templateHash, match: "numbers_changed", precedent: template };
    }
    return { ...claim, exactHash, templateHash, match: "new", precedent: null };
  });
}

// For "same sentence, numbers changed: 12 → 21".
export function numberChanges(before: string, after: string): { from: string; to: string }[] {
  const a = extractNumbers(before);
  const b = extractNumbers(after);
  const changes: { from: string; to: string }[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) changes.push({ from: a[i] ?? "—", to: b[i] ?? "—" });
  }
  return changes;
}

// Sentences that lean on context elsewhere (footnotes, "see terms") are never
// stored as standalone precedents: they were only acceptable next to that context.
const CONTEXT_DEPENDENT = /[*†‡¹²³⁴⁵⁶⁷⁸⁹]|\bsee (?:terms|below|details|disclosures?|footnotes?)\b/i;

export type EligibilityInput = {
  sentence: string;
  hasFinding: boolean; // any finding on this sentence: open, accepted or dismissed
  assetHasHiddenText: boolean;
};

export function precedentEligibility(input: EligibilityInput): { eligible: boolean; reason?: string } {
  if (input.assetHasHiddenText) return { eligible: false, reason: "Asset contains hidden text" };
  if (input.hasFinding) return { eligible: false, reason: "Sentence had a finding" };
  if (CONTEXT_DEPENDENT.test(input.sentence)) {
    return { eligible: false, reason: "Depends on a footnote or terms elsewhere" };
  }
  return { eligible: true };
}

// Hash of the whole creative (text plus image bytes) that an approval binds to.
export function contentHash(text: string, image?: Buffer | null): string {
  const imageHash = image ? createHash("sha256").update(image).digest("hex") : null;
  return sha256([text, imageHash ?? ""]);
}
