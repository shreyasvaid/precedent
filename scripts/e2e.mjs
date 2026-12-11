// End-to-end check of the submitter flow against a running server, using the real
// forms the way a browser without JavaScript would (progressive enhancement).
// Usage: npm run build && npm start, then BASE_URL=http://localhost:3000 node scripts/e2e.mjs
// Note: creates a test asset in whatever database the server points at.
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
let cookie = "";
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

async function get(path, c = cookie) {
  const r = await fetch(BASE + path, { headers: { cookie: c }, redirect: "manual" });
  return { status: r.status, location: r.headers.get("location"), html: await r.text() };
}

// Collect hidden fields of the first form that contains `marker`. Home-page tour
// forms (they carry a `next` page) are skipped: the plain persona buttons are wanted.
function formFields(html, marker) {
  const forms = [...html.matchAll(/<form[\s\S]*?<\/form>/g)].map((m) => m[0]).filter((f) => !f.includes('name="next"'));
  const form = forms.find((f) => f.includes(marker));
  if (!form) throw new Error("form not found: " + marker);
  const fields = {};
  for (const tag of form.match(/<input[^>]*>/g) ?? []) {
    const name = tag.match(/name="([^"]*)"/)?.[1];
    const type = tag.match(/type="([^"]*)"/)?.[1];
    if (name && type === "hidden") fields[decode(name)] = decode(tag.match(/value="([^"]*)"/)?.[1] ?? "");
  }
  return fields;
}

async function post(path, fields, c = cookie) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  const r = await fetch(BASE + path, { method: "POST", body: fd, headers: { cookie: c, origin: BASE }, redirect: "manual" });
  const set = r.headers.get("set-cookie");
  return { status: r.status, location: r.headers.get("location"), set, html: await r.text() };
}

const ok = (cond, label) => { console.log((cond ? "PASS " : "FAIL ") + label); if (!cond) process.exitCode = 1; };
const text = (html) => decode(html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
const RUN = Date.now().toString(36); // unique titles per run, so old runs can't satisfy checks
// Persona ids are looked up by name on the picker, not hardcoded.
const personaId = (html, name) => [...html.matchAll(/<form[\s\S]*?<\/form>/g)].map((m) => m[0]).find((f) => f.includes(name)).match(/name="userId" value="(\d+)"/)[1];

// 1. Pick persona Maya (in-house marketer, id 1)
const home = await get("/", "");
const MAYA = personaId(home.html, "Maya Chen");
const JORDAN = personaId(home.html, "Jordan Lee");
const DIEGO = personaId(home.html, "Diego Alvarez");
let r = await post("/", { ...formFields(home.html, `name="userId" value="${MAYA}"`), userId: MAYA }, "");
ok(r.status === 303 && r.location?.endsWith("/assets") && r.set?.includes("precedent_persona="), "choose persona redirects to /assets and sets a cookie");
ok(/HttpOnly/i.test(r.set ?? "") && /SameSite=lax/i.test(r.set ?? ""), "cookie is HttpOnly and SameSite=Lax");
cookie = r.set.split(";")[0];

// 2. Submit a flawed ad
const submit = await get("/submit");
ok(submit.status === 200 && text(submit.html).includes("New submission"), "submit page renders for a submitter");
const flawed = "Get up to $40,000 with payments as low as $199/month! Guaranteed approval.\nApply today at clearpath.example.";
r = await post("/submit", {
  ...formFields(submit.html, "Run pre-flight check"),
  title: `E2E flawed email ${RUN}`, product: "personal_loan", channel: "email", content: flawed,
});
ok(r.status === 303 && /\/assets\/\d+$/.test(r.location ?? ""), "creating an asset redirects to its page");
const assetPath = new URL(r.location, BASE).pathname;

let page = await get(assetPath);
let t = text(page.html);
ok(t.includes("Trigger terms need full disclosure") && t.includes("Prohibited guarantee or claim"), "pre-flight shows Reg Z trigger and guarantee findings");
ok(t.includes("Email needs unsubscribe and postal address"), "pre-flight shows CAN-SPAM findings");
ok(/3 of 3 sentences need review/.test(t.replace(/\s+/g," ")), "sentence count shown (all new: empty precedent library)");
ok(page.html.includes("decoration-red-600"), "blocker spans are highlighted in the text");

// 3. Fix it and re-run
const fixed = "Get up to $40,000. Payments as low as $199/month for 60 months at 12.99% APR. Approval is subject to credit review.\nClearPath Financial, LLC, 100 Example St, Suite 200, Austin, TX 78701. Unsubscribe";
r = await post(assetPath, { ...formFields(page.html, "Re-run check"), content: fixed });
ok(r.status === 200, "re-run check responds");
page = await get(assetPath);
t = text(page.html);
ok(/Findings \( ?0 to address\)/.test(t) && t.includes("v1"), "after the fix: 0 open findings, still v1 (draft edited in place)");

// 4. Submit for review
r = await post(assetPath, formFields(page.html, "Submit for review"));
ok(r.status === 303, "submit for review redirects");
page = await get(assetPath);
t = text(page.html);
ok(t.includes("In review") && t.includes("With compliance for review") && !t.includes("Re-run check"), "status is In review and editing is locked");

// 5. Access control
const list = await get("/assets");
ok(text(list.html).includes(`E2E flawed email ${RUN}`), "My submissions lists the asset");
const reviewerCookie = (await post("/", { ...formFields(home.html, `name="userId" value="${JORDAN}"`), userId: JORDAN }, "")).set.split(";")[0];
let res = await get(assetPath, reviewerCookie);
ok(/NEXT_REDIRECT;replace;\/;307/.test(res.html) && !res.html.includes("$40,000"), "a reviewer is redirected away from the submitter page, nothing leaked");
const diegoCookie = (await post("/", { ...formFields(home.html, `name="userId" value="${DIEGO}"`), userId: DIEGO }, "")).set.split(";")[0];
res = await get(assetPath, diegoCookie);
ok(/NEXT_HTTP_ERROR_FALLBACK;404/.test(res.html) && !res.html.includes("$40,000"), "another submitter gets the 404 page for someone else's asset, nothing leaked");
const forged = cookie.replace(/=(\d+)\./, "=2.");
res = await get("/assets", forged);
ok(res.status === 307 && res.location?.endsWith("/"), "a cookie edited to another user id gets a real 307 from the proxy");
res = await get("/submit", "");
ok(res.status === 307, "no cookie at all gets a real 307 from the proxy");
res = await get("/queue", cookie);
ok(/NEXT_REDIRECT;replace;\/;307/.test(res.html), "a submitter can't open the reviewer queue");

console.log("asset:", assetPath);
