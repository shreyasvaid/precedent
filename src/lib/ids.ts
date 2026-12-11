// Ids arrive as strings from URLs and forms. Anything that isn't a positive
// Postgres integer is treated as "not found" instead of reaching the database.
const MAX_INT4 = 2_147_483_647;

export function parseId(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{1,10}$/.test(value)) return null;
  const n = Number(value);
  return n > 0 && n <= MAX_INT4 ? n : null;
}
