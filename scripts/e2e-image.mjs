// End-to-end check of image submissions against a running server: upload,
// text extraction (a REAL model call), findings on the extracted text, who can
// see the image, rejected uploads, editing extracted text, and Fast lane for
// image assets (same text + different image is NOT Fast lane).
// Usage: BASE_URL=http://localhost:3000 node scripts/e2e-image.mjs
// Note: creates test assets in whatever database the server uses.
import { readFileSync } from "node:fs";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const RUN = Date.now().toString(36);
const BANNER = readFileSync(new URL("./fixtures/banner.png", import.meta.url));
const CLEAN = readFileSync(new URL("./fixtures/banner-clean.png", import.meta.url));
const CLEAN_BLUE = readFileSync(new URL("./fixtures/banner-clean-blue.png", import.meta.url));
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const text = (html) => decode(html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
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
  // Hidden fields plus ticked, enabled checkboxes (like a browser submits).
  return (form.match(/<input[^>]*>/g) ?? [])
    .filter((t) => /type="hidden"/.test(t) || (/type="checkbox"/.test(t) && /checked/.test(t) && !/disabled/.test(t)))
    .map((t) => [decode(t.match(/name="([^"]*)"/)[1]), decode(t.match(/value="([^"]*)"/)?.[1] ?? "")]);
}
async function post(path, fields, cookie = "") {
  const fd = new FormData();
  for (const [k, v] of fields) {
    if (v instanceof Uint8Array) fd.append(k, new Blob([v], { type: "image/png" }), "upload.png");
    else fd.append(k, v);
  }
  const r = await fetch(BASE + path, { method: "POST", body: fd, headers: { cookie, origin: BASE }, redirect: "manual" });
  return { status: r.status, location: r.headers.get("location"), set: r.headers.get("set-cookie"), html: await r.text() };
}
async function login(name) {
  const home = await get("/");
  return (await post("/", formFields(home.html, name))).set.split(";")[0];
}
async function submitAsset(cookie, title, { image, content = "" }) {
  const page = await get("/submit", cookie);
  const fields = [...formFields(page.html, "Run pre-flight check"), ["title", title], ["product", "personal_loan"], ["channel", "display"], ["content", content]];
  if (image) fields.push(["image", image]);
  const r = await post("/submit", fields, cookie);
  if (!r.location) return { error: text(r.html) };
  const path = new URL(r.location, BASE).pathname;
  const html = (await get(path, cookie)).html;
  return { path, id: path.split("/").pop(), html, versionId: Number(html.match(/\/api\/versions\/(\d+)\/image/)?.[1]) };
}
const imageUrl = (versionId) => `/api/versions/${versionId}/image`;

// Approval waits for the AI review, which a browser starts from the page. Do the
// same: find the runAiCheck action id in the served JavaScript and call it.
async function runAi(path, versionId, cookie) {
  const html = await (await fetch(BASE + path, { headers: { cookie } })).text();
  let id;
  for (const chunk of new Set([...html.matchAll(/src="(\/_next\/static\/[^"]+\.js)"/g)].map((m) => m[1]))) {
    id = (await (await fetch(BASE + chunk)).text()).match(/"([0-9a-f]{40,})",[^"]{0,80}"runAiCheck"/)?.[1];
    if (id) break;
  }
  if (!id) throw new Error("runAiCheck action id not found");
  await fetch(BASE + path, {
    method: "POST",
    headers: { cookie, origin: BASE, "next-action": id, "content-type": "text/plain;charset=UTF-8", accept: "text/x-component" },
    body: JSON.stringify([versionId]),
  }).then((r) => r.text());
}

const maya = await login("Maya Chen");
const diego = await login("Diego Alvarez");
const jordan = await login("Jordan Lee");

// 1. Upload a banner with no pasted copy: its text is extracted and checked.
const banner = await submitAsset(maya, `Image banner ${RUN}`, { image: BANNER });
if (banner.error) {
  // Extraction is an AI call: the per-IP / global limits can refuse it (by design).
  const reason = banner.error.match(/Too many AI requests[^.]*\.|Couldn't read text[^.]*\./)?.[0] ?? banner.error.slice(0, 200);
  console.log(`FAIL uploading a banner creates the asset: ${reason}`);
  process.exit(1);
}
const t = text(banner.html ?? "");
ok(Boolean(banner.path), "uploading a banner creates the asset");
ok(t.includes("Text read from the image automatically"), "the page says the text was read from the image");
ok(/payments as low as \$199/i.test(t), "the extracted text contains the banner's payment claim");
ok(t.includes("Trigger terms need full disclosure") && t.includes("Prohibited guarantee"), "rules run on the extracted text");

// 2. Who can see the image.
let r = await get(imageUrl(banner.versionId), maya);
ok(r.status === 200 && r.headers.get("content-type") === "image/png" && r.headers.get("x-content-type-options") === "nosniff", "the owner gets the image as image/png with nosniff");
ok(/sandbox/.test(r.headers.get("content-security-policy") ?? ""), "the image response is sandboxed");
ok((await get(imageUrl(banner.versionId), diego)).status === 404, "another submitter gets 404");
ok((await get(imageUrl(banner.versionId), jordan)).status === 404, "a reviewer gets 404 before the version is submitted");
ok((await get(imageUrl(banner.versionId), "")).status === 307, "no cookie: redirected by the proxy");
ok((await get("/api/versions/abc/image", maya)).status === 404, "a bad id gets 404");

// 3. Editing the extracted text records that it was edited.
await post(banner.path, [...formFields(banner.html, "Re-run check"), ["content", "ClearPath Personal Loans\nCheck your rate in minutes.\nclearpath.example"]], maya);
const edited = text((await get(banner.path, maya)).html);
ok(edited.includes("edited by the submitter"), "edited extracted text is labeled as edited");
ok(
  edited.includes("Text doesn't match the image") && edited.includes("In the image"),
  "editing the violations out of the text doesn't hide them: the image's own text is still checked",
);
await post(banner.path, formFields((await get(banner.path, maya)).html, "Submit for review"), maya);
ok((await get(imageUrl(banner.versionId), jordan)).status === 200, "a reviewer can see the image once it's submitted");
ok(text((await get(`/review/${banner.id}`, jordan)).html).includes("Submitted creative"), "the review page shows the creative beside the text");

// 4. Uploads that aren't PNG/JPEG, or are too big, are refused.
const svgAsPng = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>");
let bad = await submitAsset(maya, `Fake image ${RUN}`, { image: svgAsPng });
ok(bad.error?.includes("Upload a PNG or JPEG image"), "an SVG named .png is refused");
const huge = new Uint8Array(1_100_000);
huge.set(BANNER.subarray(0, 8));
bad = await submitAsset(maya, `Huge image ${RUN}`, { image: huge });
ok(bad.error?.includes("Keep the image under"), "an image over the size cap is refused");

// 5. A flawed banner with clean pasted copy is NOT a way around the rules: the
//    image's own text is read and compared, and its violations are reported.
const sneaky = await submitAsset(maya, `Sneaky deck ${RUN}`, { image: BANNER, content: `ClearPath Personal Loans. Check your rate in minutes, ref ${RUN}.` });
const st = text(sneaky.html);
ok(st.includes("Copy was pasted alongside the image"), "with pasted copy, the reviewer is told the image text was compared");
ok(st.includes("Text doesn't match the image") && st.includes("In the image"), "differences and the image's own violations are reported");

// 6. Fast lane for images needs the same image AND text as an approved version.
const COPY = "ClearPath Personal Loans\nRates from 8.99% to 35.99% APR.\nCheck your rate in minutes.\nclearpath.example";
const deck = await submitAsset(maya, `Clean deck ${RUN}`, { image: CLEAN, content: COPY });
ok(!text(deck.html).includes("Text doesn't match the image"), "a clean banner with matching copy has no mismatch finding");
await runAi(deck.path, deck.versionId, maya);
await post(deck.path, formFields((await get(deck.path, maya)).html, "Submit for review"), maya);
const review = await get(`/review/${deck.id}`, jordan);
await post(`/review/${deck.id}`, [...formFields(review.html, 'name="versionId"'), ["decision", "approved"]], jordan);
ok(text((await get(deck.path, maya)).html).includes("Approved by"), "the clean image ad is approved");
const same = await submitAsset(maya, `Same image ${RUN}`, { image: CLEAN, content: COPY });
const other = await submitAsset(maya, `Other image ${RUN}`, { image: CLEAN_BLUE, content: COPY });
for (const a of [same, other]) {
  await runAi(a.path, a.versionId, maya);
  await post(a.path, formFields((await get(a.path, maya)).html, "Submit for review"), maya);
}
const queue = (await get("/queue", jordan)).html;
const row = (title) => text([...queue.matchAll(/<tr[\s\S]*?<\/tr>/g)].map((m) => m[0]).find((x) => x.includes(title)) ?? "");
ok(row(`Same image ${RUN}`).includes("Fast lane"), "same image and same text as an approved version: Fast lane");
ok(row(`Other image ${RUN}`).length > 0 && !row(`Other image ${RUN}`).includes("Fast lane"), "same text but a different image: not Fast lane");

console.log("assets:", banner.id, sneaky.id, deck.id, same.id, other.id);
