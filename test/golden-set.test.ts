import { afterEach, describe, expect, it, vi } from 'vitest';
import { expandExpected, GOLDEN_SET_PATH, parseGoldenSet, setName, setPathFromArgs } from '../src/golden-set.js';

const markdown = `# Golden set

Intro text that is not an entry.

---

## GS-01
- **Question:** Is data kept confidential?
- **Expected requirement:** Annex I, Part I (2)(e)
- **Expected verdict:** Not met
- **Rationale:** Planned only.

## GS-02
- **Question:** Are vulnerabilities handled and disclosed?
- **Expected requirement:** Annex I, Part II (5) and (6)

## GS-03
- **Question:** An entry without an expected requirement

## HO-01
**Question:** Held-out question without a list marker?
**Expected requirement:** Annex I, Part I (2)(e) and (f)
**Expected verdict:** Partially met
`;

describe('parseGoldenSet', () => {
  afterEach(() => vi.restoreAllMocks());

  it('parses GS and HO entries and skips malformed ones', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const entries = parseGoldenSet(markdown);

    expect(entries).toEqual([
      {
        id: 'GS-01',
        question: 'Is data kept confidential?',
        expected: 'Annex I, Part I (2)(e)',
        acceptable: ['Annex I, Part I (2)(e)'],
        expectedVerdict: 'Not met',
      },
      {
        id: 'GS-02',
        question: 'Are vulnerabilities handled and disclosed?',
        expected: 'Annex I, Part II (5) and (6)',
        acceptable: ['Annex I, Part II (5)', 'Annex I, Part II (6)'],
        expectedVerdict: null,
      },
      {
        id: 'HO-01',
        question: 'Held-out question without a list marker?',
        expected: 'Annex I, Part I (2)(e) and (f)',
        acceptable: ['Annex I, Part I (2)(e)', 'Annex I, Part I (2)(f)'],
        expectedVerdict: 'Partially met',
      },
    ]);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toContain('GS-03');
  });

  it('returns no entries for a document without entries', () => {
    expect(parseGoldenSet('# Nothing here\n\n## Notes\n- **Question:** not an entry\n')).toEqual([]);
  });
});

describe('expandExpected', () => {
  it('returns a citation without alternatives unchanged', () => {
    expect(expandExpected('Annex I, Part I (2)(e)')).toEqual(['Annex I, Part I (2)(e)']);
    expect(expandExpected('Article 14')).toEqual(['Article 14']);
  });

  it('expands "and" / "or" / comma alternatives', () => {
    expect(expandExpected('Annex I, Part II (1), (2) or (3)')).toEqual([
      'Annex I, Part II (1)',
      'Annex I, Part II (2)',
      'Annex I, Part II (3)',
    ]);
  });

  it('lets a shorter alternative inherit the leading levels', () => {
    expect(expandExpected('Annex I, Part I (2)(e) and (f)')).toEqual([
      'Annex I, Part I (2)(e)',
      'Annex I, Part I (2)(f)',
    ]);
  });
});

describe('setPathFromArgs / setName', () => {
  it('defaults to the golden set', () => {
    expect(setPathFromArgs([])).toBe(GOLDEN_SET_PATH);
  });

  it('accepts --set <path> and --set=<path>', () => {
    expect(setPathFromArgs(['--rerank', '--set', 'data/held-out-set.md'])).toBe('data/held-out-set.md');
    expect(setPathFromArgs(['--set=data/held-out-set.md'])).toBe('data/held-out-set.md');
  });

  it('rejects --set without a path', () => {
    expect(() => setPathFromArgs(['--set'])).toThrow('--set needs a path');
    expect(() => setPathFromArgs(['--set', '--rerank'])).toThrow('--set needs a path');
    expect(() => setPathFromArgs(['--set='])).toThrow('--set needs a path');
  });

  it('derives the set name from the path', () => {
    expect(setName('data/held-out-set.md')).toBe('held-out-set');
  });
});
