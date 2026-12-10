// Demo personas, not real auth. The cookie holds only a user id plus an HMAC
// signature, so it can't be edited to impersonate another user id without the
// server secret. The role is always looked up in the database, never trusted
// from the cookie.
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { users } from "@/db/schema";
import { decodeSession as decodeToken, encodeSession as encodeToken } from "@/lib/session-token";

export const SESSION_COOKIE = "precedent_persona"; // also read in src/proxy.ts

function secret(): string {
  const value = process.env.SESSION_SECRET;
  if (!value) throw new Error("SESSION_SECRET is not set");
  return value;
}

export function encodeSession(userId: number): string {
  return encodeToken(userId, secret());
}

export type CurrentUser = typeof users.$inferSelect;

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const userId = decodeToken((await cookies()).get(SESSION_COOKIE)?.value, secret());
  if (userId === null) return null;
  const [user] = await getDb().select().from(users).where(eq(users.id, userId));
  return user ?? null;
}

// For pages: send people without the right persona back to the picker.
export async function requireUser(role?: CurrentUser["role"]): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user || (role && user.role !== role)) redirect("/");
  return user;
}
