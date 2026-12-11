// Review deadlines. An item is due 2 business days after it entered the queue,
// or by its launch date if that's sooner: an ad can't go live before it's
// approved. Weekends don't count. Times are UTC; a launch date means the start
// of that day.
export const SLA_BUSINESS_DAYS = 2;

export function addBusinessDays(from: Date, days: number): Date {
  const d = new Date(from);
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) left--;
  }
  return d;
}

export function dueAt(submittedAt: Date, launchDate: string | null): Date {
  const sla = addBusinessDays(submittedAt, SLA_BUSINESS_DAYS);
  if (!launchDate) return sla;
  const launch = new Date(`${launchDate}T00:00:00Z`);
  return Number.isNaN(launch.getTime()) || launch > sla ? sla : launch;
}

export type SlaState = { tone: "overdue" | "soon" | "ok"; label: string };

function span(ms: number): string {
  const h = Math.round(ms / 3_600_000);
  if (h < 1) return "<1h";
  if (h < 48) return `${h}h`;
  return `${Math.round(h / 24)}d`;
}

export function slaState(due: Date, now: Date = new Date()): SlaState {
  const left = due.getTime() - now.getTime();
  if (left <= 0) return { tone: "overdue", label: `Overdue ${span(-left)}` };
  return { tone: left <= 24 * 3_600_000 ? "soon" : "ok", label: `Due in ${span(left)}` };
}

// A launch date from the form: YYYY-MM-DD, a real date, today or later, within a year.
export function parseLaunchDate(raw: unknown, now: Date = new Date()): { ok: true; value: string | null } | { ok: false } {
  if (raw === null || raw === undefined || raw === "") return { ok: true, value: null };
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return { ok: false };
  const d = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw) return { ok: false };
  const today = new Date(now.toISOString().slice(0, 10) + "T00:00:00Z");
  const yearOut = new Date(today);
  yearOut.setUTCFullYear(yearOut.getUTCFullYear() + 1);
  return d < today || d > yearOut ? { ok: false } : { ok: true, value: raw };
}
