import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import * as schema from "./schema";

// neon-serverless (WebSocket Pool) rather than neon-http, because approving an
// asset writes several tables and needs a real interactive transaction.
// Node 22+ has a global WebSocket, so no extra config is needed.
export function connect(connectionString: string) {
  const pool = new Pool({ connectionString, idleTimeoutMillis: 10_000 });
  // A dropped idle connection (e.g. while a serverless instance is frozen) emits
  // an error on the pool; without a listener that would crash the process.
  pool.on("error", (err: Error) => console.error("Postgres pool error:", err.message));
  return drizzle({ client: pool, schema, casing: "snake_case" });
}

let instance: ReturnType<typeof connect> | undefined;

// The app's connection (DATABASE_URL), created lazily so `next build` doesn't
// need it just to import this file.
export function getDb() {
  if (!instance) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not set");
    instance = connect(connectionString);
  }
  return instance;
}

// The owner's connection, used only to reset the demo (TRUNCATE needs the
// table owner). Falls back to DATABASE_URL while the app still runs as owner.
export function getOwnerDb() {
  const connectionString = process.env.DATABASE_URL_OWNER ?? process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL_OWNER is not set");
  return connect(connectionString);
}

export type Db = ReturnType<typeof getDb>;
// The handle a db.transaction() callback receives.
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
