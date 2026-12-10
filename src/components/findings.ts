// Shared ordering so the numbers in the text match the numbers in the list:
// sentence-level findings in reading order, then whole-asset findings.
type Orderable = { id: number; spanStart: number | null };

export function orderFindings<T extends Orderable>(findings: T[]): (T & { n: number })[] {
  const spanned = findings.filter((f) => f.spanStart !== null).sort((a, b) => a.spanStart! - b.spanStart! || a.id - b.id);
  const whole = findings.filter((f) => f.spanStart === null);
  return [...spanned, ...whole].map((f, i) => ({ ...f, n: i + 1 }));
}
