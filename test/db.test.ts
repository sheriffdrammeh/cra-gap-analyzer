import { describe, expect, it } from 'vitest';
import { toVectorLiteral } from '../src/db.js';

describe('toVectorLiteral', () => {
  it('formats a vector as a pgvector literal', () => {
    expect(toVectorLiteral([0.1, 0.2, 0.3])).toBe('[0.1,0.2,0.3]');
  });

  it('keeps negative numbers, integers and exponents', () => {
    expect(toVectorLiteral([-0.5, 1, 1e-7])).toBe('[-0.5,1,1e-7]');
  });

  it('formats an empty vector', () => {
    expect(toVectorLiteral([])).toBe('[]');
  });
});
