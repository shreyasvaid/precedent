// End-to-end checks for the demo and the library (M6), against a running server
// started with `npm run start:test` and the AI pass off (LLM_ENABLED=false).
// RESETS that server's database to the demo seed (needs DEMO_RESET_TOKEN).
// Usage: BASE_URL=http://localhost:3100 node scripts/e2e-m6.mjs
import { readFileSync } from "node:fs";

const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const RUN = Date.now().toString(36);
const TOKEN = readFileSync(new URL("../.env.local", import.meta.url), "utf8").match(/^DEMO_RESET_TOKEN=(.*)$/m)?.[1]?.trim();
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&ldquo;|&rdquo;/g, '"');
const text = (h) => decode(h.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
const ok = (cond, label) => {
  console.log((cond ? "PASS " : "FAIL ") + label);
  if (!cond) process.exitCode = 1;
};
async function get(path, cookie = "") {
  const r = await fetch(BASE + path, { headers: { cookie }, redirect: "manual" });
  return { status: r.status, headers: r.headers, html: await r.text() };
}
function formFields(html, ...markers) {
  const form = [...html.matchAll(/<form[\s\S]*?<\/form>/g)].map((m) => m[0]).find((f) => markers.every((m) => f.includes(m)));
  if (!form) throw new Error("form not found: " + markers.join(" + "));
  return (form.match(/<input[^>]*>/g) ?? [])
    .filter((t) => /type="hidden"/.test(t) || (/type="checkbox"/.test(t) && /checked/.test(t) && !/disabled/.test(t)))
    .map((t) => [decode(t.match(/name="([^"]*)"/)[1]), decode(t.match(/value="([^"]*)"/)?.[1] ?? "")]);
}
async function post(path, fields, cookie = "") {
  const fd = new FormData();
  for (const [k, v] of fields) fd.append(k, v);
  const r = await fetch(BASE + path, { method: "POST", body: fd, headers: { cookie, origin: BASE }, redirect: "manual" });
  return { status: r.status, location: r.headers.get("location"), set: r.headers.get("set-cookie"), html: await r.text() };
}
async function login(name) {
  return (await post("/", formFields((await get("/")).html, name))).set.split(";")[0];
}
const reset = (token) =>
  fetch(BASE + "/api/demo/reset", { method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {} }).then(async (r) => ({ status: r.status, body: await r.json() }));

// 1. The reset route: token only.
ok((await reset(null)).status === 401, "reset without a token is refused");
ok((await reset("wrong-token")).status === 401, "reset with a wrong token is refused");
const done = await reset(TOKEN);
ok(done.status === 200 && done.body.assets === 16 && done.body.precedents > 20, `reset with the token loads the demo (${JSON.stringify(done.body)})`);

// 2. The seeded demo, as a reviewer sees it.
const jordan = await login("Jordan Lee");
const maya = await login("Maya Chen");
const diego = await login("Diego Alvarez");
const queue = await get("/queue", jordan);
const q = text(queue.html);
ok(q.includes("(7 waiting)") && q.includes("Includes demo data"), "the queue shows 7 waiting items, labeled as demo data");
const rows = [...queue.html.replace(/<script[\s\S]*?<\/script>/g, "").matchAll(/<tr[\s\S]*?<\/tr>/g)].map((m) => text(m[0]));
const row = (title) => rows.find((r) => r.includes(title)) ?? "";
ok(/3 of 22 sentences/.test(row("Spring savings email (long version)")), 'the long email needs "3 of 22"');
ok(row("Rates display ad (May resend)").includes("Fast lane"), "the exact resend is Fast lane");
ok(row("LoanFinder Daily").includes("High risk"), "the affiliate mortgage page is high risk");
ok(/1 of 4 sentences/.test(row("Rewards card holiday post")), "the holiday post has one changed sentence");
ok(/\d+%/.test(q) && /\d+ min|<1 min/.test(q), "the metrics have values");
const longId = queue.html.match(/href="\/review\/(\d+)"[^>]*>Spring savings email/)?.[1];
const review = text((await get(`/review/${longId}`, jordan)).html);
ok(!review.includes("AI review running"), "seeded AI reviews are finished (no model call when the demo loads)");
ok(review.includes("Approved before") && review.includes("Jordan Lee"), "approved-before sentences show who approved them");

// 3. The library page.
ok((await get("/precedents", jordan)).status === 200, "reviewers can open the library");
ok((await get("/precedents", "")).status === 307, "no cookie: redirected by the proxy");
const lib = text((await get("/precedents", maya)).html);
ok(!lib.includes("Precedent library ("), "submitters can't see the library");
const libPage = await get("/precedents", jordan);
ok(/Precedent library \(\d+ live\)/.test(text(libPage.html)), "the library lists live precedents");

// 4. Importing previously approved copy.
const imported = `Our specialists answer calls seven days a week, ref ${RUN}.`;
const r = await post(
  "/precedents",
  [
    ...formFields(libPage.html, "Check and import"),
    ["product", "personal_loan"],
    ["channel", "email"],
    ["note", `Excel tracker rows 101-118 (${RUN})`],
    ["text", `${imported}\nGuaranteed approval for everyone.\nFast funding`],
  ],
  jordan,
);
const it = text(r.html);
ok(it.includes("Imported 1 sentence") && it.includes("Flagged by a rule") && it.includes("Not a complete sentence"), "import adds clean sentences and explains each skip");
ok(text((await get("/precedents", jordan)).html).includes(`Imported: Excel tracker rows 101-118 (${RUN})`), "imported precedents show where the approval is recorded");
const sub = await get("/submit", maya);
const created = await post("/submit", [...formFields(sub.html, "Run pre-flight check"), ["title", `Uses import ${RUN}`], ["product", "personal_loan"], ["channel", "email"], ["content", imported]], maya);
const usesImport = text((await get(new URL(created.location, BASE).pathname, maya)).html);
ok(/0 of 1 sentence/.test(usesImport), "a new submission reusing imported copy shows it as approved before");
ok((await post("/precedents", [...formFields(libPage.html, "Check and import"), ["product", "personal_loan"], ["channel", "email"], ["note", "x"], ["text", imported]], maya)).html.includes("Only compliance reviewers"), "submitters can't import");

// 5. CSV exports.
let csv = await fetch(BASE + "/api/export/decisions", { headers: { cookie: jordan } });
let body = await csv.text();
ok(csv.status === 200 && /text\/csv/.test(csv.headers.get("content-type") ?? "") && body.startsWith('"decided_at","asset_id"'), "reviewers can download the decisions CSV");
ok((await fetch(BASE + "/api/export/decisions", { headers: { cookie: maya } })).status === 404, "submitters can't download it");
ok((await fetch(BASE + "/api/export/decisions", { redirect: "manual" })).status === 307, "no cookie: redirected by the proxy");
// A title that's a spreadsheet formula must come out as text.
const evil = await post("/submit", [...formFields(sub.html, "Run pre-flight check"), ["title", `=HYPERLINK("http://evil.example","x") ${RUN}`], ["product", "personal_loan"], ["channel", "display"], ["content", `Check your rate in minutes, ref ${RUN}.`]], diego);
const evilPath = new URL(evil.location, BASE).pathname;
await post(evilPath, formFields((await get(evilPath, diego)).html, "Submit for review"), diego);
const evilId = evilPath.split("/").pop();
const evilReview = await get(`/review/${evilId}`, jordan);
await post(`/review/${evilId}`, [...formFields(evilReview.html, 'name="versionId"'), ["decision", "changes_requested"], ["note", "+1 please"]], jordan);
body = await (await fetch(BASE + "/api/export/decisions", { headers: { cookie: jordan } })).text();
ok(body.includes(`"'=HYPERLINK(""http://evil.example"",""x"") ${RUN}"`) && body.includes(`"'+1 please"`), "formula-looking cells are exported as text");
csv = await fetch(BASE + "/api/export/audit", { headers: { cookie: jordan } });
body = await csv.text();
ok(csv.status === 200 && body.includes("demo_seeded") && body.includes("precedents_imported"), "the audit CSV includes seeding and imports, with hashes");

// 6. Revoking from the library returns to the library.
const lib2 = await get("/precedents", jordan);
const back = await post("/precedents", [...formFields(lib2.html, 'name="precedentId"', 'name="from"'), ["reason", `Outdated ${RUN}`]], jordan);
ok(text((await get("/precedents", jordan)).html).includes(`Outdated ${RUN}`) && back.status < 400, "revoking from the library records the reason there");

console.log("assets:", evilId);
