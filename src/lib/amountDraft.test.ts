import { describe, expect, it } from 'vitest';
import { formatExactAmount, parseExactAmount, parseOptionalAmount, reformatAmountDraft } from './amountDraft';

describe('strict financial amount drafts', () => {
  it('prefills and preserves exact imported values, including beyond two decimals', () => {
    for (const n of [0, 1.005, 0.0000001, 5e-324, 999999999999999.9, 1e15, 123456.7890123]) {
      for (const lang of ['en', 'id'] as const) expect(parseExactAmount(formatExactAmount(n, lang), lang, n)).toBe(n);
    }
    expect(formatExactAmount(200.12345, 'en')).toBe('200.12345');
    expect(formatExactAmount(1250.5, 'id')).toBe('1.250,50');
    expect(parseExactAmount('0200.1234500', 'en', 200.12345)).toBe(200.12345);
    expect(parseExactAmount('1.000,000', 'id', 1000)).toBe(1000);
  });
  it('validates new amounts by locale, distinguishes explicit zero and formatting', () => {
    expect(parseExactAmount('1,234.50', 'en', 1)).toBe(1234.5);
    expect(parseExactAmount('1.234,50', 'id', 1)).toBe(1234.5);
    expect(parseExactAmount('1,234.5000', 'en', 1234.5)).toBe(1234.5);
    expect(parseExactAmount('0', 'en', 1200)).toBe(0);
    expect(parseExactAmount('.5', 'en', 100)).toBe(0.5);
    expect(parseExactAmount('0,50', 'id', 100)).toBe(0.5);
  });
  it('preserves accepted legacy valid locale formatting without permissive coercion', () => {
    expect(formatExactAmount(1_500_000,'en')).toBe('1,500,000');
    expect(formatExactAmount(1_500_000,'id')).toBe('1.500.000');
    expect(formatExactAmount(1250.55,'en')).toBe('1,250.55');
    expect(formatExactAmount(1250.55,'id')).toBe('1.250,55');
    expect(parseExactAmount('1,500,000.75','en')).toBe(1500000.75);
    expect(parseExactAmount('1.500.000,75','id')).toBe(1500000.75);
    expect(parseExactAmount('250000,4','id')).toBe(250000.4);
    expect(parseExactAmount('005000','en')).toBe(5000);
    expect(parseExactAmount('.5','en')).toBe(.5);
    expect(parseExactAmount(',5','id')).toBe(.5);
  });
  it('explicitly rejects former silent rounding, stripping and clamping behavior', () => {
    for(const [raw,lang] of [['Rp 1,500,000','en'],['Rp 1.500.000','id'],['1250.559','en'],['1250,559','id'],['-500','en'],['1e30','en'],['1250.','en'],['1250,','id']] as const) {
      const draft={raw,lang};
      expect(parseExactAmount(raw,lang)).toBeNull();
      expect(reformatAmountDraft(draft,lang)).toBe(draft);
    }
  });
  it('distinguishes optional blank, explicit zero and malformed text without sanitizing', () => {
    expect(parseOptionalAmount({raw:'',lang:'en'})).toEqual({kind:'blank'});
    expect(parseOptionalAmount({raw:'  ',lang:'id'})).toEqual({kind:'blank'});
    expect(parseOptionalAmount({raw:'0',lang:'id'})).toEqual({kind:'value',value:0});
    for(const raw of ['abc','-10','1e20','123.456','999,999,999,999,999.99']) expect(parseOptionalAmount({raw,lang:'en'})).toEqual({kind:'invalid'});
    expect(parseOptionalAmount({raw:'123.456',lang:'en'},123.456)).toEqual({kind:'value',value:123.456});
  });
  it('retains the old locale for malformed text and safely reformats valid or imported exact values', () => {
    const invalid={raw:'1,2',lang:'en' as const};
    expect(reformatAmountDraft(invalid,'id')).toBe(invalid);
    expect(reformatAmountDraft({raw:'1,234.50',lang:'en'},'id')).toEqual({raw:'1.234,50',lang:'id'});
    expect(reformatAmountDraft({raw:'1,000.123456',lang:'en'},'id',1000.123456)).toEqual({raw:'1.000,123456',lang:'id'});
  });
  it('rejects malformed, blank, negative, over-limit, rounded or silently truncated edits', () => {
    for (const raw of ['', ' ', '-', '-10', '+10', 'abc10', '1e20', '1,2', '1,000.2.5', '10.', '1,000,000,000,000,001', '1,000,000,000,000,000.01', '999,999,999,999,999.99', '10.123', '0.001', '1 234']) expect(parseExactAmount(raw, 'en', 100)).toBeNull();
    for (const raw of ['-10', '1.23', '1,2,3', '1.000,001', 'abc0', '0,']) expect(parseExactAmount(raw, 'id', 100)).toBeNull();
  });
});
