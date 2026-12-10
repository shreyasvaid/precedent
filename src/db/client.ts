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
  return drizzle({ client: new Pool({ connectionString }), schema, casing: "snake_case" });
}

let instance: ReturnType<typeof createDb> | undefined;

export function getDb() {
  instance ??= createDb();
  return instance;
}
