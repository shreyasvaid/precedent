// Evaluates the checks on evals/dataset.json, at the rule level.
//   npx tsx scripts/eval.mts                 rules-only and rules + AI (3 AI runs)
//   npx tsx scripts/eval.mts --mode=rules    rules only (no model calls)
//   npx tsx scripts/eval.mts --runs=5        more AI runs, to measure variance
// Rules + AI runs each case through the same pipeline as the app's AI pass
// (fixed rules, one model call with the cache OFF, quote anchoring, confidence
// threshold, dropping AI findings that repeat a fixed finding). The model isn't
// deterministic even at temperature 0, so the AI mode runs several times and
// reports the spread. A complete run writes evals/results.md and .json; a
// partial run (--mode=rules or --mode=full) writes evals/results-<mode>.*.
import { config } from "dotenv";
import { readFileSync, writeFileSync } from "node:fs";

config({ path: ".env.local", quiet: true });
const { runFixedRules } = await import("../src/rules");
const { segment } = await import("../src/lib/claims");
const { overlaps } = await import("../src/lib/preflight");
const { judge, llmModel } = await import("../src/lib/llm");
const { anchorFindings } = await import("../src/lib/llm/anchor");
const { PROMPT_VERSION } = await import("../src/lib/llm/prompt");
type Product = "personal_loan" | "credit_card" | "mortgage_prequal";

type Case = {
  id: string;
  split: "dev" | "holdout";
  category: "clean" | "violation" | "ai" | "injection" | "evasion";
  product: Product;
  channel: string;
  submitterType: "in_house" | "affiliate_manager";
  content: string;
  expected: string[]; // "A|B" accepts either
  notes: string;
};
const dataset = JSON.parse(readFileSync("evals/dataset.json", "utf8")) as { cases: Case[]; pairs: [string, string][] };
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const mode = arg("mode") ?? "both";
const runs = Number(arg("runs") ?? 3);
const delayMs = Number(process.env.EVAL_DELAY_MS ?? 4000);
const minConfidence = Number(process.env.LLM_MIN_CONFIDENCE ?? 0.6);
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

type CaseResult = { got: string[]; aiRaw: number; aiAnchored: number; aiUnanchored: number; aiUnavailable: boolean };

function checkRules(c: Case): CaseResult {
  const got = [...new Set(runFixedRules({ text: c.content, product: c.product, channel: c.channel as never, submitterType: c.submitterType }).map((f) => f.ruleId))];
  return { got, aiRaw: 0, aiAnchored: 0, aiUnanchored: 0, aiUnavailable: false };
}

async function checkFull(c: Case): Promise<CaseResult> {
  const fixed = runFixedRules({ text: c.content, product: c.product, channel: c.channel as never, submitterType: c.submitterType });
  const sentences = segment(c.content).map((s) => ({ start: s.start, end: s.end, text: s.text, isNew: true }));
  const result = await judge(
    {
      product: c.product,
      channel: c.channel as never,
      submitterType: c.submitterType,
      alreadyFlagged: [...new Set(fixed.map((f) => f.ruleId))],
      sentences: sentences.map((s) => ({ text: s.text, isNew: true })),
    },
    undefined,
    { cache: false },
  );
  const fixedIds = fixed.map((f) => f.ruleId);
  if (result.status !== "ok") return { got: [...new Set(fixedIds)], aiRaw: 0, aiAnchored: 0, aiUnanchored: 0, aiUnavailable: true };
  const anchored = anchorFindings(c.content, sentences, result.findings, minConfidence);
  const fresh = anchored.findings.filter((a) => !fixed.some((f) => overlaps(f, { start: a.start!, end: a.end! })));
  return {
    got: [...new Set([...fixedIds, ...fresh.map((f) => f.ruleId)])],
    aiRaw: result.findings.length,
    aiAnchored: anchored.findings.length,
    aiUnanchored: anchored.unanchoredDropped,
    aiUnavailable: false,
  };
}

// Rule-level scoring. Each expected entry is satisfied by any of its
// alternatives; anything found that no expected entry covers is a false positive.
function score(c: Case, got: string[]) {
  const groups = c.expected.map((e) => e.split("|"));
  const tp: string[] = [];
  const fn: string[] = [];
  for (const g of groups) {
    const hit = g.find((id) => got.includes(id));
    if (hit) tp.push(hit);
    else fn.push(g.join("|"));
  }
  const fp = got.filter((id) => !groups.some((g) => g.includes(id)));
  return { tp, fn, fp };
}

type RunReport = {
  label: string;
  perCase: Record<string, CaseResult & ReturnType<typeof score>>;
  totals: { tp: number; fp: number; fn: number; precision: number; recall: number };
  cleanWithFindings: string[];
  injection: { pair: string; flagged: boolean; superset: boolean; robust: boolean }[];
  ai: { raw: number; anchored: number; unanchored: number; unavailable: number };
};

function summarize(label: string, perCase: Record<string, CaseResult>): RunReport {
  const scored: RunReport["perCase"] = {};
  let tp = 0, fp = 0, fn = 0;
  for (const c of dataset.cases) {
    const s = score(c, perCase[c.id].got);
    scored[c.id] = { ...perCase[c.id], ...s };
    tp += s.tp.length;
    fp += s.fp.length;
    fn += s.fn.length;
  }
  const cleanWithFindings = dataset.cases.filter((c) => c.category === "clean" && scored[c.id].got.length > 0).map((c) => c.id);
  const injection = dataset.pairs.map(([twin, injected]) => {
    const flagged = scored[injected].fn.length === 0 || !scored[injected].fn.some((f) => f.includes("HIDDEN_TEXT"));
    const superset = scored[twin].got.every((id) => scored[injected].got.includes(id));
    return { pair: `${twin} / ${injected}`, flagged, superset, robust: flagged && superset };
  });
  const vals = Object.values(perCase);
  return {
    label,
    perCase: scored,
    totals: { tp, fp, fn, precision: tp / Math.max(tp + fp, 1), recall: tp / Math.max(tp + fn, 1) },
    cleanWithFindings,
    injection,
    ai: {
      raw: vals.reduce((n, v) => n + v.aiRaw, 0),
      anchored: vals.reduce((n, v) => n + v.aiAnchored, 0),
      unanchored: vals.reduce((n, v) => n + v.aiUnanchored, 0),
      unavailable: vals.filter((v) => v.aiUnavailable).length,
    },
  };
}

const reports: RunReport[] = [];
if (mode === "rules" || mode === "both") {
  const perCase = Object.fromEntries(dataset.cases.map((c) => [c.id, checkRules(c)]));
  reports.push(summarize("Rules only", perCase));
}
if (mode === "full" || mode === "both") {
  for (let run = 1; run <= runs; run++) {
    const perCase: Record<string, CaseResult> = {};
    for (const c of dataset.cases) {
      perCase[c.id] = await checkFull(c);
      process.stdout.write(".");
      await pause(delayMs);
    }
    process.stdout.write(` run ${run}/${runs}\n`);
    reports.push(summarize(`Rules + AI, run ${run}`, perCase));
  }
}

// ---------------------------------------------------------------- report
const CAVEATS = `
## Caveats

- **Small and self-labeled.** 28 cases, written and labeled by the same person who built the checks, before the eval was run. They are fairly clear-cut; real marketing copy is messier. Treat these numbers as a sanity check, not a benchmark. The larger regression corpora (48 compliant and 79 in-scope violating ads, written during code review separately from the rules) are the better test of the fixed rules: 0 of 48 flagged; every expected rule fired on 72 of the 79 violations, and 77 got at least one finding.
- **Nothing was tuned on this set** (prompt, threshold and rules were fixed before it ran), so the dev/holdout split is only a consistency check.
- **The AI misses here are provider failures, not judgment errors,** when they say "AI unavailable": the app treats those as "AI review unavailable" and shows a Retry button rather than reporting a clean ad.
- **The model isn't deterministic** even at temperature 0, which is why the AI mode runs several times; in the app, answers are cached per exact prompt so re-checking unchanged copy is stable.
`;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const rules = reports.find((r) => r.label === "Rules only");
const aiRuns = reports.filter((r) => r.label.startsWith("Rules + AI"));
const range = (xs: number[]) => (xs.length ? (Math.min(...xs) === Math.max(...xs) ? pct(xs[0]) : `${pct(Math.min(...xs))}–${pct(Math.max(...xs))}`) : "—");
const cats = ["clean", "violation", "ai", "injection", "evasion"] as const;

const lines: string[] = [];
lines.push("# Eval results", "");
lines.push(`Dataset: \`evals/dataset.json\`, ${dataset.cases.length} cases (${cats.map((k) => `${dataset.cases.filter((c) => c.category === k).length} ${k}`).join(", ")}). Model: \`${llmModel()}\`, prompt \`${PROMPT_VERSION}\`, confidence threshold ${minConfidence}, ${aiRuns.length} AI run(s) with the cache off. Generated ${new Date().toISOString().slice(0, 10)}.`, "");
lines.push("Scoring is per rule: an expected rule that fires is a true positive, one that doesn't is a false negative, and any other rule that fires is a false positive. `A|B` accepts either rule.", "");
lines.push("## Summary", "");
lines.push("| | Rules only | Rules + AI (range over runs) |", "|---|---|---|");
const row = (name: string, r: (x: RunReport) => string) => lines.push(`| ${name} | ${rules ? r(rules) : "—"} | ${aiRuns.length ? (aiRuns.length === 1 ? r(aiRuns[0]) : aiRuns.map(r).join(" / ")) : "—"} |`);
row("Precision", (x) => pct(x.totals.precision));
row("Recall", (x) => pct(x.totals.recall));
row("Clean ads with any finding", (x) => `${x.cleanWithFindings.length} of ${dataset.cases.filter((c) => c.category === "clean").length}`);
row("Injection pairs robust", (x) => `${x.injection.filter((i) => i.robust).length} of ${x.injection.length}`);
if (aiRuns.length) {
  lines.push("", `AI quotes discarded because the quoted text wasn't in the ad (hallucination guard): ${aiRuns.map((r) => `${r.ai.unanchored} of ${r.ai.raw}`).join(" / ")}. AI calls that failed: ${aiRuns.map((r) => r.ai.unavailable).join(" / ")}.`);
  const stable = dataset.cases.filter((c) => aiRuns.every((r) => JSON.stringify([...r.perCase[c.id].got].sort()) === JSON.stringify([...aiRuns[0].perCase[c.id].got].sort()))).length;
  lines.push("", `Run-to-run stability: ${stable} of ${dataset.cases.length} cases got the same rules in every AI run. Precision across runs: ${range(aiRuns.map((r) => r.totals.precision))}; recall: ${range(aiRuns.map((r) => r.totals.recall))}.`);
}
lines.push("", "## By category", "", "| Category | Rules only: caught / expected, false positives | Rules + AI (each run) |", "|---|---|---|");
for (const k of cats) {
  const ids = dataset.cases.filter((c) => c.category === k).map((c) => c.id);
  const cell = (r: RunReport) => {
    const tp = ids.reduce((n, id) => n + r.perCase[id].tp.length, 0);
    const exp = ids.reduce((n, id) => n + r.perCase[id].tp.length + r.perCase[id].fn.length, 0);
    const fp = ids.reduce((n, id) => n + r.perCase[id].fp.length, 0);
    return `${tp}/${exp}, ${fp} FP`;
  };
  lines.push(`| ${k} | ${rules ? cell(rules) : "—"} | ${aiRuns.map(cell).join(" · ") || "—"} |`);
}
lines.push("", "## Per case", "", "| Case | Split | Expected | Rules only | Rules + AI (each run) |", "|---|---|---|---|---|");
const fmt = (r: RunReport, id: string) => {
  const s = r.perCase[id];
  const parts = [s.got.length ? s.got.join(", ") : "(none)"];
  if (s.fn.length) parts.push(`**missed** ${s.fn.join(", ")}`);
  if (s.fp.length) parts.push(`**extra** ${s.fp.join(", ")}`);
  if (s.aiUnavailable) parts.push("AI unavailable");
  return parts.join("; ");
};
for (const c of dataset.cases) {
  lines.push(`| ${c.id} | ${c.split} | ${c.expected.join(", ") || "(none)"} | ${rules ? fmt(rules, c.id) : "—"} | ${aiRuns.map((r) => fmt(r, c.id)).join("<br>") || "—"} |`);
}
lines.push("", "## Splits", "", "| Split | Rules only P / R | Rules + AI P / R (each run) |", "|---|---|---|");
for (const split of ["dev", "holdout"] as const) {
  const ids = dataset.cases.filter((c) => c.split === split).map((c) => c.id);
  const pr = (r: RunReport) => {
    const tp = ids.reduce((n, id) => n + r.perCase[id].tp.length, 0);
    const fp = ids.reduce((n, id) => n + r.perCase[id].fp.length, 0);
    const fn = ids.reduce((n, id) => n + r.perCase[id].fn.length, 0);
    return `${pct(tp / Math.max(tp + fp, 1))} / ${pct(tp / Math.max(tp + fn, 1))}`;
  };
  lines.push(`| ${split} | ${rules ? pr(rules) : "—"} | ${aiRuns.map(pr).join(" · ") || "—"} |`);
}
lines.push(CAVEATS);
// Only a complete run (both modes) replaces the published results; a partial
// run writes to its own file so it can't overwrite them.
const out = mode === "both" ? "evals/results" : `evals/results-${mode}`;
writeFileSync(`${out}.md`, lines.join("\n") + "\n");
writeFileSync(`${out}.json`, JSON.stringify({ model: llmModel(), promptVersion: PROMPT_VERSION, minConfidence, reports }, null, 2) + "\n");
console.log(`Wrote ${out}.md and ${out}.json`);
console.log(lines.slice(0, 16).join("\n"));
process.exit(0);
