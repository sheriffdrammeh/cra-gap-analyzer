import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ASSESS_MODEL_ID, cacheKey, SYSTEM_PROMPT, validate, type Candidate, type EvidenceFile } from '../src/assess.js';

const candidates: Candidate[] = [
  { citation: 'Annex I, Part I (2)(c)', body: 'ensure that vulnerabilities can be addressed through security updates' },
  { citation: 'Annex I, Part I (2)(e)', body: 'protect the confidentiality of stored, transmitted or otherwise processed data' },
];

const evidence: EvidenceFile[] = [
  { name: 'README.md', text: '# SecureSense\n\nThe device sends readings over MQTT.\nTLS is planned for\n   phase 2.\n' },
  { name: 'threat-model.md', text: '| OTA updates | Tampering | Signed OTA updates are planned. |\n' },
];

const valid = {
  citation: 'Annex I, Part I (2)(e)',
  verdict: 'Not met',
  rationale: 'Encryption is planned but not implemented.',
  evidence_file: 'README.md',
  evidence_quote: 'TLS is planned for phase 2.',
};

describe('validate', () => {
  it('passes a valid answer (whitespace runs in the evidence are normalised)', () => {
    expect(validate(valid, candidates, evidence)).toEqual([]);
  });

  it('passes an answer without a quote', () => {
    expect(validate({ ...valid, evidence_file: null, evidence_quote: null }, candidates, evidence)).toEqual([]);
  });

  it('flags invalid_citation when the citation is not a retrieved candidate', () => {
    expect(validate({ ...valid, citation: 'Annex I, Part II (1)' }, candidates, evidence)).toEqual(['invalid_citation']);
  });

  it('flags invalid_citation for a near miss of a candidate citation', () => {
    expect(validate({ ...valid, citation: 'Annex I, Part I (2)(e) ' }, candidates, evidence)).toEqual([
      'invalid_citation',
    ]);
  });

  it('flags ungrounded_quote when the quote is not verbatim in the evidence', () => {
    expect(validate({ ...valid, evidence_quote: 'TLS is implemented.' }, candidates, evidence)).toEqual([
      'ungrounded_quote',
    ]);
  });

  it('flags ungrounded_quote when the quote is in a different evidence file', () => {
    expect(
      validate({ ...valid, evidence_file: 'threat-model.md', evidence_quote: 'TLS is planned for phase 2.' }, candidates, evidence),
    ).toEqual(['ungrounded_quote']);
  });

  it('flags ungrounded_quote for an empty quote', () => {
    expect(validate({ ...valid, evidence_quote: '   ' }, candidates, evidence)).toEqual(['ungrounded_quote']);
  });

  it('flags an unknown evidence file and an invalid verdict', () => {
    expect(validate({ ...valid, verdict: 'Mostly met', evidence_file: 'secrets.md' }, candidates, evidence)).toEqual([
      'invalid_verdict',
      'invalid_evidence_file',
      'ungrounded_quote',
    ]);
  });
});

describe('cacheKey', () => {
  const question = 'Is data encrypted?';
  const base = cacheKey(question, candidates, evidence);

  it('is stable for identical inputs', () => {
    expect(cacheKey(question, structuredClone(candidates), structuredClone(evidence))).toBe(base);
  });

  it('keeps the existing cache format for the default prompt', () => {
    const promptHash = createHash('sha256').update(SYSTEM_PROMPT).digest('hex').slice(0, 16);
    expect(base.startsWith(`${ASSESS_MODEL_ID}|${promptHash}|`)).toBe(true);
    expect(base.endsWith(`|${question}`)).toBe(true);
    expect(cacheKey(question, candidates, evidence, SYSTEM_PROMPT)).toBe(base);
  });

  it('changes when the system prompt changes', () => {
    expect(cacheKey(question, candidates, evidence, `${SYSTEM_PROMPT}\n7. Be brief.`)).not.toBe(base);
  });

  it('changes when the evidence text changes', () => {
    const changed = evidence.map((f, i) => (i === 0 ? { ...f, text: `${f.text}TLS is now enabled.\n` } : f));
    expect(cacheKey(question, candidates, changed)).not.toBe(base);
  });

  it('changes when an evidence file name changes', () => {
    const renamed = evidence.map((f, i) => (i === 0 ? { ...f, name: 'README-old.md' } : f));
    expect(cacheKey(question, candidates, renamed)).not.toBe(base);
  });

  it('changes when the candidates change', () => {
    expect(cacheKey(question, candidates.slice(0, 1), evidence)).not.toBe(base);
    expect(cacheKey(question, [...candidates].reverse(), evidence)).not.toBe(base);
    expect(
      cacheKey(question, [...candidates, { citation: 'Annex I, Part II (1)', body: 'SBOM' }], evidence),
    ).not.toBe(base);
  });

  it('changes when the question changes', () => {
    expect(cacheKey('Is data signed?', candidates, evidence)).not.toBe(base);
  });
});
