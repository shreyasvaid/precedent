// Signing for the demo persona cookie: "<userId>.<hmac>". Kept free of Next.js
// imports so it can be unit-tested.
import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "precedent_persona";

function sign(userId: number, secret: string): string {
  return createHmac("sha256", secret).update(`persona:${userId}`).digest("hex");
}

export function encodeSession(userId: number, secret: string): string {
  return `${userId}.${sign(userId, secret)}`;
}

export function decodeSession(value: string | undefined, secret: string): number | null {
  // Strict shape: "<digits>.<64 hex chars>", nothing else.
  const match = value ? /^(\d{1,10})\.([0-9a-f]{64})$/.exec(value) : null;
  if (!match) return null;
  const [, idPart, signature] = match;
  const userId = Number(idPart);
  if (userId <= 0) return null;
  const expected = Buffer.from(sign(userId, secret), "hex");
  const given = Buffer.from(signature, "hex");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return userId;
}
