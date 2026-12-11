// Serves an uploaded creative to the people allowed to see its asset: the
// submitter who owns it, or a reviewer once that version was submitted. Same
// rules as the pages. Anything else gets a plain 404, so ids can't be probed.
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { assets, versions } from "@/db/schema";
import { sniffImage } from "@/lib/image";
import { parseId } from "@/lib/ids";
import { getCurrentUser } from "@/lib/session";

const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(_request: Request, ctx: RouteContext<"/api/versions/[id]/image">) {
  const user = await getCurrentUser();
  const versionId = parseId((await ctx.params).id);
  if (!user || !versionId) return notFound();
  const [row] = await getDb()
    .select({ imageData: versions.imageData, submittedAt: versions.submittedAt, submitterId: assets.submitterId })
    .from(versions)
    .innerJoin(assets, eq(assets.id, versions.assetId))
    .where(eq(versions.id, versionId));
  if (!row?.imageData) return notFound();
  const allowed = user.role === "submitter" ? row.submitterId === user.id : Boolean(row.submittedAt);
  if (!allowed) return notFound();
  // The type comes from the stored bytes, never from anything the uploader said.
  const mime = sniffImage(row.imageData);
  if (!mime) return notFound();
  return new Response(new Uint8Array(row.imageData), {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
