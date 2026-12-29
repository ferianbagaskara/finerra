import { describe, expect, it } from 'vitest';
import { formatBulkBalance, parseBulkBalance } from './bulkBalanceInput';

describe('bulk balance drafts', () => {
  it('prefills and preserves exact imported values, including beyond two decimals', () => {
    for (const n of [0, 1.005, 0.0000001, 5e-324, 999999999999999.9, 1e15, 123456.7890123]) {
      for (const lang of ['en', 'id'] as const) expect(parseBulkBalance(formatBulkBalance(n, lang), lang, n)).toBe(n);
    }
    expect(formatBulkBalance(200.12345, 'en')).toBe('200.12345');
    expect(formatBulkBalance(1250.5, 'id')).toBe('1.250,50');
    expect(parseBulkBalance('0200.1234500', 'en', 200.12345)).toBe(200.12345);
    expect(parseBulkBalance('1.000,000', 'id', 1000)).toBe(1000);
  });
  it('validates new amounts by locale, distinguishes explicit zero and formatting', () => {
    expect(parseBulkBalance('1,234.50', 'en', 1)).toBe(1234.5);
    expect(parseBulkBalance('1.234,50', 'id', 1)).toBe(1234.5);
    expect(parseBulkBalance('1,234.5000', 'en', 1234.5)).toBe(1234.5);
    expect(parseBulkBalance('0', 'en', 1200)).toBe(0);
    expect(parseBulkBalance('.5', 'en', 100)).toBe(0.5);
    expect(parseBulkBalance('0,50', 'id', 100)).toBe(0.5);
  });
  it('rejects malformed, blank, negative, over-limit, rounded or silently truncated edits', () => {
    for (const raw of ['', ' ', '-', '-10', '+10', 'abc10', '1e20', '1,2', '1,000.2.5', '10.', '1,000,000,000,000,001', '1,000,000,000,000,000.01', '999,999,999,999,999.99', '10.123', '0.001', '1 234']) expect(parseBulkBalance(raw, 'en', 100)).toBeNull();
    for (const raw of ['-10', '1.23', '1,2,3', '1.000,001', 'abc0', '0,']) expect(parseBulkBalance(raw, 'id', 100)).toBeNull();
  });
});
