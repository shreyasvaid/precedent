// The notification emails, written as plain text. Pure so they're unit-tested.
// The demo shows them in an in-app inbox (no mail provider, no real addresses);
// production would hand the same subject and body to an email or Slack provider.
import { FIXED_RULES } from "@/rules";
import { IMAGE_TEXT_MISMATCH } from "@/rules/image-text";
import { LLM_RULES } from "@/rules/llm-rules";

const RULE_TITLES = new Map<string, string>([...FIXED_RULES, ...LLM_RULES, IMAGE_TEXT_MISMATCH].map((r) => [r.id, r.title]));
export const ruleTitle = (ruleId: string) => RULE_TITLES.get(ruleId) ?? ruleId;

const firstName = (name: string) => name.split(" ")[0];
const SIGN_OFF = "Precedent · ClearPath marketing compliance";

type Finding = { ruleId: string; quote: string | null; suggestedFix: string | null };

export function decisionEmail(input: {
  decision: "approved" | "changes_requested";
  assetTitle: string;
  versionNo: number;
  submitterName: string;
  reviewerName: string;
  note: string | null;
  acceptedFindings: Finding[];
  precedentsCreated: number;
}): { subject: string; body: string } {
  const { assetTitle, versionNo } = input;
  const lines = [`Hi ${firstName(input.submitterName)},`, ""];
  if (input.decision === "approved") {
    lines.push(`${input.reviewerName} approved v${versionNo} of "${assetTitle}".`, "");
    lines.push("The approval covers exactly this version: any edit to the text or image needs a new review.");
    if (input.precedentsCreated > 0) {
      lines.push(
        `${input.precedentsCreated} new sentence${input.precedentsCreated === 1 ? " was" : "s were"} added to the approved library, so future ads that reuse ${input.precedentsCreated === 1 ? "it" : "them"} will be faster to review.`,
      );
    }
    if (input.note) lines.push("", "Note from the reviewer:", input.note);
  } else {
    lines.push(`${input.reviewerName} reviewed v${versionNo} of "${assetTitle}" and requested changes.`);
    if (input.note) lines.push("", "Note from the reviewer:", input.note);
    if (input.acceptedFindings.length) {
      lines.push("", "To fix before resubmitting:");
      for (const f of input.acceptedFindings) {
        const quote = f.quote ? `: "${f.quote}"` : "";
        lines.push(`☐ ${ruleTitle(f.ruleId)}${quote}${f.suggestedFix ? ` (${f.suggestedFix})` : ""}`);
      }
    }
    lines.push("", "Edit the asset to start a new version; sentences you don't change stay marked as unchanged for the reviewer.");
  }
  lines.push("", SIGN_OFF);
  const subject = input.decision === "approved" ? `Approved: "${assetTitle}" (v${versionNo})` : `Changes requested: "${assetTitle}" (v${versionNo})`;
  return { subject, body: lines.join("\n") };
}

export function resubmittedEmail(input: {
  assetTitle: string;
  versionNo: number;
  submitterName: string;
  reviewerName: string;
}): { subject: string; body: string } {
  const body = [
    `Hi ${firstName(input.reviewerName)},`,
    "",
    `${input.submitterName} resubmitted "${input.assetTitle}" as v${input.versionNo}, after your request for changes. It's back in your queue.`,
    "",
    `Sentences unchanged since v${input.versionNo - 1} are marked on the review page, so you only need to check the fixes.`,
    "",
    SIGN_OFF,
  ].join("\n");
  return { subject: `Resubmitted: "${input.assetTitle}" (v${input.versionNo})`, body };
}

// A fictional address for display: the demo never sends mail.
export const demoAddress = (name: string) => `${name.toLowerCase().replace(/[^a-z]+/g, ".").replace(/^\.|\.$/g, "")}@clearpath.example`;
