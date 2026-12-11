// Uploaded creatives: PNG or JPEG only, identified by their bytes (never by the
// file name or the browser's claimed type), and capped in size.
export const MAX_IMAGE_BYTES = Number(process.env.MAX_IMAGE_BYTES ?? 1_000_000);

export type ImageMime = "image/png" | "image/jpeg";

export function sniffImage(bytes: Uint8Array): ImageMime | null {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= 8 && png.every((b, i) => bytes[i] === b)) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

export type ImageCheck = { ok: true; bytes: Buffer; mime: ImageMime } | { ok: false; error: string };

export async function readUploadedImage(file: File): Promise<ImageCheck> {
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: `Keep the image under ${Math.round(MAX_IMAGE_BYTES / 1000)} KB.` };
  const bytes = Buffer.from(await file.arrayBuffer());
  const mime = sniffImage(bytes);
  if (!mime) return { ok: false, error: "Upload a PNG or JPEG image." };
  return { ok: true, bytes, mime };
}
