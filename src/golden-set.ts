// Question-set parsing shared by the retrieval and assessment evaluations.
// A set is the golden set (entries "## GS-xx") or the held-out set (entries "## HO-xx").
import { basename, extname } from 'node:path';

export const GOLDEN_SET_PATH = 'data/golden-set.md';

/** The path given with `--set <path>` (or `--set=<path>`), defaulting to the golden set. */
export function setPathFromArgs(args: string[] = process.argv.slice(2)): string {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg.startsWith('--set=')) {
      const value = arg.slice('--set='.length);
      if (!value) throw new Error('--set needs a path, e.g. --set data/held-out-set.md');
      return value;
    }
    if (arg === '--set') {
      const value = args[i + 1];
      if (!value || value.startsWith('--')) throw new Error('--set needs a path, e.g. --set data/held-out-set.md');
      return value;
    }
  }
  return GOLDEN_SET_PATH;
}

/** The set's file name without extension, used in results file names: "data/held-out-set.md" -> "held-out-set". */
export function setName(path: string): string {
  return basename(path, extname(path));
}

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
  const sections = markdown.split(/^## (?=(?:GS|HO)-\d+)/m).slice(1);
  for (const section of sections) {
    const id = section.match(/^((?:GS|HO)-\d+)/)?.[1];
    const question = section.match(/^\s*-?\s*\*\*Question:\*\*\s*(.+)$/m)?.[1]?.trim();
    const expected = section.match(/^\s*-?\s*\*\*Expected requirement:\*\*\s*(.+)$/m)?.[1]?.trim();
    const expectedVerdict = section.match(/^\s*-?\s*\*\*Expected verdict:\*\*\s*(.+)$/m)?.[1]?.trim() ?? null;
    if (!id || !question || !expected) {
      console.warn(`Skipping malformed entry: ${id ?? section.slice(0, 40)}`);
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
