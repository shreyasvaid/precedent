// End-to-end check of the full loop against a running server, using the real forms
// (progressive enhancement, no JavaScript):
//   submit → accept finding → request changes → resubmit v2 → approve (precedents)
//   → a variant only needs the new sentence reviewed → an identical copy is Fast lane
//   → revoking a precedent puts the sentence back into review.
// Usage: BASE_URL=http://localhost:3000 node scripts/e2e-review.mjs
// Note: creates test assets and precedents in whatever database the server uses.
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const RUN = Date.now().toString(36); // keeps sentences unique per run so old precedents don't interfere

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

async function createAndSubmit(cookie, title, content) {
  const page = await get("/submit", cookie);
  const r = await post(
    "/submit",
    [...formFields(page.html, "Run pre-flight check"), ["title", title], ["product", "personal_loan"], ["channel", "display"], ["content", content]],
    cookie,
  );
  const path = new URL(r.location, BASE).pathname;
  const assetPage = await get(path, cookie);
  await post(path, formFields(assetPage.html, "Submit for review"), cookie);
  return { path, title, id: path.split("/").pop(), checkText: text(assetPage.html) };
}

const maya = await login("Maya Chen");
const jordan = await login("Jordan Lee");

// Sentences unique to this run.
const S1 = `Personal loans from 8.99%–35.99% APR (${RUN}).`;
const S2 = `Check your rate in minutes, ref ${RUN}.`;
const S3 = `Funds as soon as the next business day, ref ${RUN}.`;
const BAD = "Guaranteed approval!";

// 1. Submit an ad with one problem
const a = await createAndSubmit(maya.cookie, `E2E review ${RUN}`, `${S1} ${S2} ${BAD} ${S3}`);
ok(/4 of 4 sentences need review/.test(a.checkText), "a fresh ad: every sentence needs review");

// 2. Reviewer: queue, accept the finding, request changes
const queue = await get("/queue", jordan.cookie);
ok(text(queue.html).includes(`E2E review ${RUN}`), "the asset appears in the reviewer queue");
let review = await get(`/review/${a.id}`, jordan.cookie);
ok(text(review.html).includes("Prohibited guarantee"), "review page shows the guarantee finding");
const approveDisabled = /<button[^>]*disabled=""[^>]*value="approved"|<button[^>]*value="approved"[^>]*disabled=""/.test(review.html);
ok(approveDisabled, "Approve is disabled while a finding is open");

// Try approving anyway with a direct POST: the server must refuse.
let r = await post(`/review/${a.id}`, [...formFields(review.html, 'value="approved"'), ["decision", "approved"]], jordan.cookie);
review = await get(`/review/${a.id}`, jordan.cookie);
ok(text(review.html).includes("In review") && (r.location ?? "").includes("error=open-findings"), "a forced approve POST is refused by the server");

r = await post(`/review/${a.id}`, formFields(review.html, 'name="status" value="accepted"'), jordan.cookie);
review = await get(`/review/${a.id}`, jordan.cookie);
ok(text(review.html).includes("· accepted"), "finding accepted");
r = await post(
  `/review/${a.id}`,
  [...formFields(review.html, 'value="changes_requested"'), ["decision", "changes_requested"], ["note", "Remove the guarantee."]],
  jordan.cookie,
);
ok(r.location?.includes(`/queue?decided=${a.id}`), "request changes redirects to the queue");

// 3. Submitter sees feedback, edits (v2), resubmits
const mine = await get("/assets", maya.cookie);
ok(text(mine.html).includes("New feedback"), "submitter sees a New feedback badge");
// The email that would be sent arrives in the submitter's inbox, with the checklist.
const inboxMessage = (html, subject) => text([...html.matchAll(/<article[\s\S]*?<\/article>/g)].map((m) => m[0]).find((m) => text(m).includes(subject)) ?? "");
ok(/Inbox\s*\d+\s*unread/.test(text(mine.html)), "the header shows unread inbox messages");
let inbox = await get("/inbox", maya.cookie);
let msg = inboxMessage(inbox.html, `Changes requested: "${a.title}" (v1)`);
ok(msg.includes("Remove the guarantee.") && msg.includes("☐") && msg.includes("New"), "inbox: the changes-requested email has the note and a checklist");
// Without JavaScript nothing is marked read just by loading the page (a browser
// marks it read once shown); the "Mark all as read" button works without it.
inbox = await get("/inbox", maya.cookie);
ok(inboxMessage(inbox.html, `Changes requested: "${a.title}" (v1)`).includes("New"), "inbox: loading the page alone (like a prefetch) doesn't mark it read");
await post("/inbox", formFields(inbox.html, "Mark all as read"), maya.cookie);
inbox = await get("/inbox", maya.cookie);
ok(!inboxMessage(inbox.html, `Changes requested: "${a.title}" (v1)`).includes("New"), "inbox: Mark all as read marks it read");
ok(!text((await get("/inbox", jordan.cookie)).html).includes(`Changes requested: "${a.title}`), "inbox: another persona can't see it");
let assetPage = await get(a.path, maya.cookie);
ok(text(assetPage.html).includes("Remove the guarantee."), "submitter sees the reviewer's note");
await post(a.path, [...formFields(assetPage.html, "Re-run check"), ["content", `${S1} ${S2} Approval is subject to credit review. ${S3}`]], maya.cookie);
assetPage = await get(a.path, maya.cookie);
ok(text(assetPage.html).includes("v2"), "the edit after changes requested creates v2");
await post(a.path, formFields(assetPage.html, "Submit for review"), maya.cookie);

// 4. Reviewer approves v2; new sentences become precedents
ok(inboxMessage((await get("/inbox", jordan.cookie)).html, `Resubmitted: "${a.title}" (v2)`).includes("unchanged since v1"), "inbox: the reviewer who asked for changes is told about the resubmission");
review = await get(`/review/${a.id}`, jordan.cookie);
ok(/unchanged since v1 \(3\)/.test(text(review.html)), "v2 marks the 3 sentences unchanged since v1");
r = await post(`/review/${a.id}`, [...formFields(review.html, 'value="approved"'), ["decision", "approved"]], jordan.cookie);
ok(r.location?.includes(`/queue?decided=${a.id}`), "v2 approved");
assetPage = await get(a.path, maya.cookie);
ok(text(assetPage.html).includes("Approved by Jordan Lee"), "submitter sees the approval");
ok(inboxMessage((await get("/inbox", maya.cookie)).html, `Approved: "${a.title}" (v2)`).includes("added to the approved library"), "inbox: the approval email counts the new precedents");

// 5. A variant with one new sentence: only that sentence needs review
const b = await createAndSubmit(maya.cookie, `E2E variant ${RUN}`, `${S1} ${S2} Now with autopay discounts, ref ${RUN}. ${S3}`);
ok(/1 of 4 sentences need review/.test(b.checkText), "a variant: only the 1 new sentence needs review");

// 6. Identical copy: Fast lane
// Exactly the approved v2 copy, sentence for sentence.
const c = await createAndSubmit(maya.cookie, `E2E identical ${RUN}`, `${S1} ${S2} Approval is subject to credit review. ${S3}`);
ok(/0 of 4 sentences need review/.test(c.checkText), "identical copy: 0 sentences need review");
const queueHtml = (await get("/queue", jordan.cookie)).html;
const queueRow = (title) => text([...queueHtml.matchAll(/<tr[\s\S]*?<\/tr>/g)].map((m) => m[0]).find((row) => row.includes(title)) ?? "");
ok(queueRow(`E2E identical ${RUN}`).includes("Fast lane"), "identical copy from an in-house marketer is Fast lane");
ok(!queueRow(`E2E variant ${RUN}`).includes("Fast lane"), "a variant with a new sentence is not Fast lane");

// 7. Revoke a precedent: the sentence goes back to review and Fast lane turns off
review = await get(`/review/${c.id}`, jordan.cookie);
ok(text(review.html).includes("Approved before") && text(review.html).includes("Jordan Lee in asset #"), "review page shows who approved each sentence and where");
await post(`/review/${c.id}`, [...formFields(review.html, 'name="precedentId"'), ["reason", "Product terms changed"]], jordan.cookie);
review = await get(`/review/${c.id}`, jordan.cookie);
ok(/1 of 4 sentences need review/.test(text(review.html)), "after revoking, that sentence needs review again");
ok(!/Fast lane/.test(text(review.html).split("Findings")[0]), "after revoking, the asset is no longer Fast lane");

console.log("assets:", a.id, b.id, c.id);
