// Signing for the demo persona cookie: "<userId>.<hmac>". Kept free of Next.js
// imports so it can be unit-tested.
import { createHmac, timingSafeEqual } from "node:crypto";

function sign(userId: number, secret: string): string {
  return createHmac("sha256", secret).update(`persona:${userId}`).digest("hex");
}

export function encodeSession(userId: number, secret: string): string {
  return `${userId}.${sign(userId, secret)}`;
}

export function decodeSession(value: string | undefined, secret: string): number | null {
  if (!value) return null;
  const [idPart, signature] = value.split(".");
  const userId = Number(idPart);
  if (!Number.isInteger(userId) || userId <= 0 || !signature) return null;
  const expected = Buffer.from(sign(userId, secret), "hex");
  const given = Buffer.from(signature, "hex");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return userId;
}
