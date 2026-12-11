// End-to-end check of the team features against a running server, using the
// real forms (no JavaScript): the home-page tour, launch dates and review
// deadlines, claiming and taking over, "resolved in v2", and batch approval of
// Fast lane items. Run against an AI-off server so approvals aren't held for an
// AI pass no browser started.
// Usage: BASE_URL=http://localhost:3100 node scripts/e2e-team.mjs
// Note: creates test assets and precedents in whatever database the server uses.
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const RUN = Date.now().toString(36);
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const text = (html) => decode(html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
const ok = (cond, label) => {
  console.log((cond ? "PASS " : "FAIL ") + label);
  if (!cond) process.exitCode = 1;
};

async function get(path, cookie) {
  const r = await fetch(BASE + path, { headers: { cookie }, redirect: "manual" });
  return { status: r.status, location: r.headers.get("location"), html: await r.text() };
}

function forms(html) {
  return [...html.matchAll(/<form[\s\S]*?<\/form>/g)].map((m) => m[0]);
}

// Hidden fields (and checked, enabled checkboxes) of the first form containing all markers.
function formFields(html, ...markers) {
  const form = forms(html).find((f) => markers.every((m) => f.includes(m)));
  if (!form) throw new Error("form not found: " + markers.join(" + "));
  const fields = [];
  for (const tag of form.match(/<input[^>]*>/g) ?? []) {
    const name = tag.match(/name="([^"]*)"/)?.[1];
    const type = tag.match(/type="([^"]*)"/)?.[1];
    const value = decode(tag.match(/value="([^"]*)"/)?.[1] ?? "");
    if (!name) continue;
    if (type === "hidden") fields.push([decode(name), value]);
    if (type === "checkbox" && /checked/.test(tag) && !/disabled/.test(tag)) fields.push([name, value]);
  }
  return fields;
}

async function post(path, fields, cookie) {
  const fd = new FormData();
  for (const [k, v] of fields) fd.append(k, v);
  const r = await fetch(BASE + path, { method: "POST", body: fd, headers: { cookie, origin: BASE }, redirect: "manual" });
  return { status: r.status, location: r.headers.get("location"), set: r.headers.get("set-cookie") };
}

async function login(name) {
  const home = await get("/", "");
  const form = forms(home.html).find((f) => f.includes(name) && !f.includes('name="next"'));
  const userId = form.match(/name="userId" value="(\d+)"/)[1];
  const r = await post("/", formFields(form, name), "");
  return { cookie: r.set.split(";")[0], userId };
}

async function createAsset(cookie, title, content, extra = []) {
  const page = await get("/submit", cookie);
  const r = await post(
    "/submit",
    [...formFields(page.html, "Run pre-flight check"), ["title", title], ["product", "personal_loan"], ["channel", "display"], ["content", content], ...extra],
    cookie,
  );
  if (!r.location) return { error: true };
  const path = new URL(r.location, BASE).pathname;
  return { path, title, id: path.split("/").pop() };
}
async function submit(cookie, path) {
  const page = await get(path, cookie);
  await post(path, formFields(page.html, "Submit for review"), cookie);
}
const queueRow = (html, title) => text([...html.matchAll(/<tr[\s\S]*?<\/tr>/g)].map((m) => m[0]).find((row) => row.includes(title)) ?? "");
const isoDay = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

const maya = await login("Maya Chen");
const jordan = await login("Jordan Lee");
const sam = await login("Sam Okafor");

// 1. The tour: one click picks a persona and opens a page; other targets are refused
{
  const home = await get("/", "");
  const form = forms(home.html).find((f) => f.includes('name="next"') && f.includes("Fast lane"));
  ok(Boolean(form), "home page shows the Start here tour");
  const fields = formFields(home.html, 'name="next"', "Fast lane");
  let r = await post("/", fields, "");
  ok(/^\/review\/\d+$/.test(new URL(r.location, BASE).pathname), "a tour step signs in and opens the review page");
  r = await post("/", fields.map(([k, v]) => [k, k === "next" ? "https://evil.example/" : v]), "");
  ok(new URL(r.location, BASE).pathname === "/queue", "a tour link to another site falls back to the queue");
}

// 2. Launch date: validated, and it sets the review deadline
const S1 = `Personal loans from 8.99% to 35.99% APR, ref ${RUN}.`;
const S2 = `Check your rate in minutes, ref ${RUN}.`;
{
  const bad = await createAsset(maya.cookie, `E2E team bad date ${RUN}`, `${S1} ${S2}`, [["launchDate", "2001-01-01"]]);
  ok(bad.error, "a launch date in the past is refused");
}
const a = await createAsset(maya.cookie, `E2E team ${RUN}`, `${S1} ${S2} Guaranteed approval!`, [["launchDate", isoDay(1)]]);
await submit(maya.cookie, a.path);
let queue = await get("/queue", jordan.cookie);
ok(/Due in \d+h/.test(queueRow(queue.html, a.title)) && queueRow(queue.html, a.title).includes(`Launches ${isoDay(1)}`), "queue shows the deadline set by the launch date");

// 3. Claims: one reviewer at a time; taking over is explicit
let review = await get(`/review/${a.id}`, jordan.cookie);
await post(`/review/${a.id}`, formFields(review.html, ">Claim<"), jordan.cookie);
queue = await get("/queue", jordan.cookie);
ok(queueRow(queue.html, a.title).includes("Claimed by you"), "the claim shows in the claimer's queue");
ok(queueRow((await get("/queue", sam.cookie)).html, a.title).includes("Jordan Lee is reviewing"), "other reviewers see who is reviewing it");
review = await get(`/review/${a.id}`, sam.cookie);
await post(`/review/${a.id}`, formFields(review.html, 'name="status" value="accepted"'), sam.cookie);
review = await get(`/review/${a.id}`, sam.cookie);
let r = await post(`/review/${a.id}`, [...formFields(review.html, 'value="changes_requested"'), ["decision", "changes_requested"], ["note", "Remove the guarantee."]], sam.cookie);
ok((r.location ?? "").includes("error=claimed-by-other"), "a decision on an item someone else claimed is refused");
review = await get(`/review/${a.id}`, sam.cookie);
await post(`/review/${a.id}`, formFields(review.html, ">Take over<"), sam.cookie);
review = await get(`/review/${a.id}`, sam.cookie);
ok(text(review.html).includes("You're reviewing this"), "taking over moves the claim");
r = await post(`/review/${a.id}`, [...formFields(review.html, 'value="changes_requested"'), ["decision", "changes_requested"], ["note", "Remove the guarantee."]], sam.cookie);
ok((r.location ?? "").includes(`/queue?decided=${a.id}`), "the new holder can decide");

// 4. Resolved in v2: the submitter sees the fix ticked; the reviewer sees it resolved
let page = await get(a.path, maya.cookie);
await post(a.path, [...formFields(page.html, "Re-run check"), ["content", `${S1} ${S2} Approval is subject to credit review.`]], maya.cookie);
page = await get(a.path, maya.cookie);
ok(text(page.html).includes("Fixed in your edit"), "the submitter's checklist ticks a fix their edit made");
await submit(maya.cookie, a.path);
review = await get(`/review/${a.id}`, sam.cookie);
ok(/Fixes you asked for in v1: 1 of 1 resolved in v2/.test(text(review.html)), "the reviewer sees which requested fixes were resolved");
ok(!queueRow((await get("/queue", sam.cookie)).html, a.title).includes("is reviewing"), "a decision releases the claim");
r = await post(`/review/${a.id}`, [...formFields(review.html, 'value="approved"'), ["decision", "approved"]], sam.cookie);
ok((r.location ?? "").includes(`/queue?decided=${a.id}`), "v2 approved");

// 5. Batch approval of Fast lane items
const b = await createAsset(maya.cookie, `E2E team resend ${RUN}`, `${S1} ${S2} Approval is subject to credit review.`);
await submit(maya.cookie, b.path);
const c = await createAsset(maya.cookie, `E2E team new copy ${RUN}`, `${S1} Brand new sentence ${RUN}.`);
await submit(maya.cookie, c.path);
queue = await get("/queue", jordan.cookie);
const panel = forms(queue.html).find((f) => f.includes("Approve selected")) ?? "";
ok(panel.includes(b.title) && !panel.includes(c.title), "the Fast lane panel lists the exact resend, not the new copy");
r = await post("/queue", [...formFields(queue.html, "Approve selected").filter(([k]) => k !== "assetId"), ["assetId", b.id], ["assetId", c.id]], jordan.cookie);
ok((r.location ?? "").includes("batchApproved=1") && (r.location ?? "").includes("batchSkipped=1"), "batch approval approves the Fast lane item and skips the other");
ok(text((await get(b.path, maya.cookie)).html).includes("Approved by Jordan Lee"), "the batch-approved item is approved");
ok(text((await get(c.path, maya.cookie)).html).includes("With compliance for review"), "the item that wasn't Fast lane is still in review");

console.log("assets:", a.id, b.id, c.id);
