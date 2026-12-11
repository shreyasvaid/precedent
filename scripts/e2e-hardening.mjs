// Checks for the issues found in the code review (M3.5), against a running server:
// bad ids, security headers, error-code mapping, and real concurrent requests.
// Usage: BASE_URL=http://localhost:3000 node scripts/e2e-hardening.mjs
// Note: creates test assets in whatever database the server uses.
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const RUN = Date.now().toString(36);
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const text = (html) => decode(html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
const ok = (cond, label) => {
  console.log((cond ? "PASS " : "FAIL ") + label);
  if (!cond) process.exitCode = 1;
};

async function get(path, cookie = "") {
  const r = await fetch(BASE + path, { headers: { cookie }, redirect: "manual" });
  return { status: r.status, headers: r.headers, location: r.headers.get("location"), html: await r.text() };
}
function formFields(html, ...markers) {
  const form = [...html.matchAll(/<form[\s\S]*?<\/form>/g)].map((m) => m[0]).find((f) => markers.every((m) => f.includes(m)));
  if (!form) throw new Error("form not found: " + markers.join(" + "));
  const fields = [];
  for (const tag of form.match(/<input[^>]*>/g) ?? []) {
    const name = tag.match(/name="([^"]*)"/)?.[1];
    const type = tag.match(/type="([^"]*)"/)?.[1];
    if (name && type === "hidden") fields.push([decode(name), decode(tag.match(/value="([^"]*)"/)?.[1] ?? "")]);
    if (name && type === "checkbox" && /checked/.test(tag) && !/disabled/.test(tag)) fields.push([name, decode(tag.match(/value="([^"]*)"/)?.[1] ?? "")]);
  }
  return fields;
}
async function post(path, fields, cookie = "") {
  const fd = new FormData();
  for (const [k, v] of fields) fd.append(k, v);
  const r = await fetch(BASE + path, { method: "POST", body: fd, headers: { cookie, origin: BASE }, redirect: "manual" });
  return { status: r.status, location: r.headers.get("location"), set: r.headers.get("set-cookie") };
}
async function login(name) {
  const home = await get("/");
  const form = [...home.html.matchAll(/<form[\s\S]*?<\/form>/g)].map((m) => m[0]).find((f) => f.includes(name));
  return (await post("/", formFields(form, name))).set.split(";")[0];
}
async function createAndSubmit(cookie, title, content) {
  const page = await get("/submit", cookie);
  const r = await post("/submit", [...formFields(page.html, "Run pre-flight check"), ["title", title], ["product", "personal_loan"], ["channel", "display"], ["content", content]], cookie);
  const path = new URL(r.location, BASE).pathname;
  return { path, id: path.split("/").pop(), page: await get(path, cookie) };
}

const maya = await login("Maya Chen");
const jordan = await login("Jordan Lee");
const sam = await login("Sam Okafor");

// Bad ids give the not-found page, never an error page or a 500.
for (const path of ["/assets/abc", "/assets/1.5", "/assets/2147483648", "/assets/99999999999999999999"]) {
  const r = await get(path, maya);
  ok(r.status < 500 && /NEXT_HTTP_ERROR_FALLBACK;404/.test(r.html) && !/couldn.t load/i.test(r.html), `${path} → not found, no error page`);
}
for (const path of ["/review/abc", "/review/2147483648"]) {
  const r = await get(path, jordan);
  ok(r.status < 500 && /NEXT_HTTP_ERROR_FALLBACK;404/.test(r.html), `${path} → not found, no error page`);
}
const home = await get("/");
const huge = await post("/", [...formFields(home.html, "Maya Chen").filter(([k]) => k !== "userId"), ["userId", "99999999999999999999"]]);
ok(huge.status < 500, "a huge userId in the persona form doesn't cause a 500");

// Security headers.
ok(home.headers.get("x-frame-options") === "DENY" && /frame-ancestors 'none'/.test(home.headers.get("content-security-policy") ?? ""), "anti-framing headers set");
ok(home.headers.get("x-content-type-options") === "nosniff" && !home.headers.get("x-powered-by"), "nosniff set, x-powered-by removed");

// ?error= only shows fixed messages.
const a = await createAndSubmit(maya, `Hardening ${RUN}`, `Check your rate in minutes, ref ${RUN}. Funds as soon as tomorrow, ref ${RUN}.`);
await post(a.path, formFields(a.page.html, "Submit for review"), maya);
let r = await get(`/review/${a.id}?error=Session%20expired%2C%20re-verify%20at%20evil.example`, jordan);
ok(!text(r.html).includes("evil.example"), "arbitrary ?error= text is not displayed");
r = await get(`/review/${a.id}?error=needs-note`, jordan);
ok(text(r.html).includes("Accept at least one finding or write a note"), "known error codes map to fixed messages");

// Two reviewers decide the same version at the same moment: exactly one wins.
const review = await get(`/review/${a.id}`, jordan);
const approveFields = [...formFields(review.html, 'name="versionId"'), ["decision", "approved"]];
const changesFields = [...formFields(review.html, 'name="versionId"'), ["decision", "changes_requested"], ["note", "Race test"]];
const [first, second] = await Promise.all([post(`/review/${a.id}`, approveFields, jordan), post(`/review/${a.id}`, changesFields, sam)]);
const outcomes = [first.location ?? "", second.location ?? ""];
ok(outcomes.filter((l) => l.includes("/queue?decided=")).length === 1 && outcomes.some((l) => l.includes("error=not-in-review")), "concurrent decisions: one succeeds, the other is refused");
ok(first.status < 500 && second.status < 500, "concurrent decisions: no 500");
const audit = text((await get(`/review/${a.id}`, jordan)).html);
ok(/Approved by|Changes requested by/.test(audit) && !(/Approved by/.test(audit) && /Changes requested by/.test(audit)), "asset ends in exactly one decided state");

// Double submit: only one "submitted" transition.
const b = await createAndSubmit(maya, `Double submit ${RUN}`, `Apply online in minutes, ref ${RUN}.`);
const submitFields = formFields(b.page.html, "Submit for review");
const subs = await Promise.all([post(b.path, submitFields, maya), post(b.path, submitFields, maya)]);
ok(subs.every((s) => s.status < 500), "double submit: no 500");
const queueText = text((await get("/queue", jordan)).html);
ok(queueText.split(`Double submit ${RUN}`).length - 1 === 1, "double submit: the asset appears once in the queue");

// Two approvals of different assets sharing a sentence, at the same moment: both succeed, one precedent.
const shared = `Shared sentence for the race, ref ${RUN}.`;
const c1 = await createAndSubmit(maya, `Race A ${RUN}`, shared);
const c2 = await createAndSubmit(maya, `Race B ${RUN}`, shared);
await post(c1.path, formFields(c1.page.html, "Submit for review"), maya);
await post(c2.path, formFields(c2.page.html, "Submit for review"), maya);
const r1 = await get(`/review/${c1.id}`, jordan);
const r2 = await get(`/review/${c2.id}`, sam);
const both = await Promise.all([
  post(`/review/${c1.id}`, [...formFields(r1.html, 'name="versionId"'), ["decision", "approved"]], jordan),
  post(`/review/${c2.id}`, [...formFields(r2.html, 'name="versionId"'), ["decision", "approved"]], sam),
]);
ok(both.every((x) => x.status < 500 && (x.location ?? "").includes("/queue?decided=")), "concurrent approvals sharing a sentence: both succeed, no 500");
const c3 = await createAndSubmit(maya, `Race C ${RUN}`, shared);
ok(/0 of 1 sentences? need review/.test(text(c3.page.html)), "the shared sentence became a precedent exactly once and matches");


// ---- M3.6: revoke, stale pages, affiliates -------------------------------------------------
const priya = await login("Priya Nair");
const approveAll = async (assetId, cookie) => {
  const page = await get(`/review/${assetId}`, cookie);
  return post(`/review/${assetId}`, [...formFields(page.html, 'name="versionId"'), ["decision", "approved"]], cookie);
};
const T1 = `Revoke race sentence one, ref ${RUN}.`;
const T2 = `Revoke race sentence two, ref ${RUN}.`;
const src = await createAndSubmit(maya, `Revoke source ${RUN}`, `${T1} ${T2}`);
await post(src.path, formFields(src.page.html, "Submit for review"), maya);
await approveAll(src.id, jordan);

// A decision posted for an older version (the submitter resubmitted since) is refused.
const stale = await createAndSubmit(maya, `Stale version ${RUN}`, `Apply in minutes, ref ${RUN}.`);
await post(stale.path, formFields(stale.page.html, "Submit for review"), maya);
const stalePage = await get(`/review/${stale.id}`, jordan);
const staleFields = [...formFields(stalePage.html, 'name="versionId"'), ["decision", "changes_requested"], ["note", "Edit please"]];
await post(`/review/${stale.id}`, staleFields, jordan);
let sp = await get(stale.path, maya);
await post(stale.path, [...formFields(sp.html, "Re-run check").filter(([k]) => k !== "content"), ["content", `Apply in minutes today, ref ${RUN}.`]], maya);
sp = await get(stale.path, maya);
await post(stale.path, formFields(sp.html, "Submit for review"), maya);
r = await post(`/review/${stale.id}`, [...formFields(stalePage.html, 'name="versionId"'), ["decision", "approved"]], jordan);
ok((r.location ?? "").includes("error=stale-version"), "a decision for an older version is refused (stale-version)");

// The reviewer loads a page; a precedent it relied on is revoked; their decision is refused.
const mirror = await createAndSubmit(maya, `Revoke mirror ${RUN}`, `${T1} ${T2} One new line, ref ${RUN}.`);
await post(mirror.path, formFields(mirror.page.html, "Submit for review"), maya);
const loaded = await get(`/review/${mirror.id}`, jordan);
ok(/1 of 3 sentences need review/.test(text(loaded.html)), "mirror: two sentences match the approved source");
await post(`/review/${mirror.id}`, [...formFields(loaded.html, 'name="precedentId"'), ["reason", "Terms changed"]], sam);
r = await post(`/review/${mirror.id}`, [...formFields(loaded.html, 'name="versionId"'), ["decision", "changes_requested"], ["note", "x"]], jordan);
ok((r.location ?? "").includes("error=matches-changed"), "a decision based on a page from before a revoke is refused (matches-changed)");
ok(/2 of 3 sentences need review/.test(text((await get(`/review/${mirror.id}`, jordan)).html)), "after the revoke, the sentence needs review again");

// Revoke racing a submitter's re-check: no 500, no deadlock, and no stale match afterwards.
const draft = await createAndSubmit(maya, `Revoke vs recheck ${RUN}`, `${T2} Another line, ref ${RUN}.`);
const draftPage = await get(draft.path, maya);
const before = await get(`/review/${mirror.id}`, sam);
const revokeT2 = formFields(before.html, 'name="precedentId"');
const results = await Promise.all([
  post(draft.path, [...formFields(draftPage.html, "Re-run check").filter(([k]) => k !== "content"), ["content", `${T2} Another line, ref ${RUN}.`]], maya),
  post(`/review/${mirror.id}`, [...revokeT2, ["reason", "Race test"]], sam),
]);
ok(results.every((x) => x.status < 500), "revoke and re-check at the same time: no 500 (no deadlock)");
ok(/2 of 2 sentences need review/.test(text((await get(draft.path, maya)).html)), "after the race, the revoked sentence shows as new");

// An affiliate resending approved copy word for word is never Fast lane.
const aff = (await get("/submit", priya)).html;
const affPost = await post(
  "/submit",
  [...formFields(aff, "Run pre-flight check"), ["title", `Affiliate resend ${RUN}`], ["product", "personal_loan"], ["channel", "display"], ["affiliatePartner", "RateCompare Hub"], ["content", `Advertiser disclosure: we may be compensated. Check your rate in minutes, ref ${RUN}.`]],
  priya,
);
const affPath = new URL(affPost.location, BASE).pathname;
await post(affPath, formFields((await get(affPath, priya)).html, "Submit for review"), priya);
const affRow = [...(await get("/queue", jordan)).html.matchAll(/<tr[\s\S]*?<\/tr>/g)].map((m) => m[0]).find((row) => row.includes(`Affiliate resend ${RUN}`)) ?? "";
ok(affRow && !text(affRow).includes("Fast lane"), "affiliate submissions are never Fast lane");

console.log("assets:", a.id, b.id, c1.id, c2.id, c3.id, src.id, stale.id, mirror.id, draft.id);
