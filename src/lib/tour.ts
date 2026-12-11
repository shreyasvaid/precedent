// The home page's guided tour picks a persona and opens a page in one click.
// Only same-site paths the chosen role can open are allowed: anything else
// (another site, a protocol-relative URL, a path for the other role) falls back
// to the role's default page, so this can't become an open redirect.
const ALLOWED = {
  reviewer: /^\/(queue|precedents|inbox|review\/\d{1,9})$/,
  submitter: /^\/(assets|submit|inbox|assets\/\d{1,9})$/,
} as const;

export function tourDestination(next: unknown, role: string): string | null {
  if (typeof next !== "string" || !(role in ALLOWED)) return null;
  return ALLOWED[role as keyof typeof ALLOWED].test(next) ? next : null;
}
