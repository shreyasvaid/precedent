import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import * as schema from "./schema";

// neon-serverless (WebSocket Pool) rather than neon-http, because approving an
// asset writes several tables and needs a real interactive transaction.
// Node 22+ has a global WebSocket, so no extra config is needed.
//
// Created lazily so `next build` doesn't need DATABASE_URL just to import this file.
function createDb() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }
  const pool = new Pool({ connectionString, idleTimeoutMillis: 10_000 });
  // A dropped idle connection (e.g. while a serverless instance is frozen) emits
  // an error on the pool; without a listener that would crash the process.
  pool.on("error", (err: Error) => console.error("Postgres pool error:", err.message));
  return drizzle({ client: pool, schema, casing: "snake_case" });
}

let instance: ReturnType<typeof createDb> | undefined;

export function getDb() {
  instance ??= createDb();
  return instance;
}

export type Db = ReturnType<typeof getDb>;
// The handle a db.transaction() callback receives.
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
