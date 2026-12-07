// Golden-set parsing shared by the retrieval and assessment evaluations.

export const GOLDEN_SET_PATH = 'data/golden-set.md';

export interface GoldenEntry {
  id: string;
  question: string;
  /** The expected requirement as written in the golden set. */
  expected: string;
  /** Citations that each count as a correct answer. */
  acceptable: string[];
  /** The expected verdict, e.g. "Not met"; null if the entry has none. */
  expectedVerdict: string | null;
}

/**
 * Expand an expected requirement into the citations that count as correct.
 * "Annex I, Part II (5) and (6)" -> ["Annex I, Part II (5)", "Annex I, Part II (6)"].
 * An alternative with fewer levels than the first inherits the leading levels:
 * "Annex I, Part I (2)(e) and (f)" -> [... (2)(e), ... (2)(f)].
 */
export function expandExpected(expected: string): string[] {
  const start = expected.indexOf(' (');
  if (start === -1) return [expected.trim()];

  const prefix = expected.slice(0, start).trim();
  const alternatives = expected
    .slice(start)
    .split(/\s*(?:,|\band\b|\bor\b)\s*/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.match(/\([^)]+\)/g) ?? []);

  const first = alternatives[0] ?? [];
  return alternatives
    .filter((levels) => levels.length > 0)
    .map((levels) => {
      const inherited = first.slice(0, Math.max(0, first.length - levels.length));
      return `${prefix} ${[...inherited, ...levels].join('')}`;
    });
}

export function parseGoldenSet(markdown: string): GoldenEntry[] {
  const entries: GoldenEntry[] = [];
  const sections = markdown.split(/^## (?=GS-\d+)/m).slice(1);
  for (const section of sections) {
    const id = section.match(/^(GS-\d+)/)?.[1];
    const question = section.match(/^\s*-?\s*\*\*Question:\*\*\s*(.+)$/m)?.[1]?.trim();
    const expected = section.match(/^\s*-?\s*\*\*Expected requirement:\*\*\s*(.+)$/m)?.[1]?.trim();
    const expectedVerdict = section.match(/^\s*-?\s*\*\*Expected verdict:\*\*\s*(.+)$/m)?.[1]?.trim() ?? null;
    if (!id || !question || !expected) {
      console.warn(`Skipping malformed golden-set entry: ${id ?? section.slice(0, 40)}`);
      continue;
    }
    entries.push({ id, question, expected, acceptable: expandExpected(expected), expectedVerdict });
  }
  return entries;
}

export function localDate(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
