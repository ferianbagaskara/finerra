import { MAX_FINERRA_AMOUNT } from '../engine/schema';
import type { Language } from '../i18n';

// Expand the shortest round-tripping JS numeric representation, including imported tiny values.
function exactDecimal(value: number): string {
  const [coefficient, exponent] = String(value).split('e');
  if (exponent === undefined) return coefficient!;
  const [integer, fraction = ''] = coefficient!.split('.');
  const digits = integer! + fraction;
  const point = integer!.length + Number(exponent);
  return point <= 0
    ? '0.' + '0'.repeat(-point) + digits
    : point >= digits.length
      ? digits + '0'.repeat(point - digits.length)
      : digits.slice(0, point) + '.' + digits.slice(point);
}

function canonicalDecimal(value: string) {
  const [integer = '', fraction = ''] = value.split('.');
  const whole = integer.replace(/^0+/, '') || '0';
  const decimals = fraction.replace(/0+$/, '');
  return decimals ? `${whole}.${decimals}` : whole;
}

/** Show the actual imported value; two decimals are an editing limit, not a reason to round existing data. */
export function formatExactAmount(value: number, lang: Language): string {
  const [whole, fraction] = exactDecimal(value).split('.');
  const thousands = lang === 'id' ? '.' : ',';
  const decimal = lang === 'id' ? ',' : '.';
  const grouped = whole!.replace(/\B(?=(\d{3})+(?!\d))/g, thousands);
  return fraction === undefined ? grouped : grouped + decimal + fraction.padEnd(2, '0');
}

/** Strict locale-aware draft parser. Only an exact already-stored value may exceed two decimals. */
export function parseExactAmount(raw: string, lang: Language, baseline?: number): number | null {
  const input = raw.trim();
  if (!input || input.length > 1024) return null;
  const thousands = lang === 'id' ? '.' : ',';
  const decimal = lang === 'id' ? ',' : '.';
  const parts = input.split(decimal);
  if (parts.length > 2) return null;
  const integer = parts[0]!;
  const fraction = parts[1];
  if (fraction !== undefined && !/^\d+$/.test(fraction)) return null;
  const groups = integer.split(thousands);
  if (groups.length > 1) {
    if (!/^\d{1,3}$/.test(groups[0]!) || !groups.slice(1).every((group) => /^\d{3}$/.test(group))) return null;
  } else if (!/^\d*$/.test(integer)) return null;
  if (!integer && fraction === undefined) return null;
  const normalized = canonicalDecimal(groups.join('') + (fraction === undefined ? '' : '.' + fraction));
  if (baseline !== undefined && normalized === canonicalDecimal(exactDecimal(baseline))) return baseline;
  if ((normalized.split('.')[1]?.length ?? 0) > 2) return null;
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount < 0 || amount > MAX_FINERRA_AMOUNT) return null;
  // Reject values Number cannot faithfully represent (e.g. cents near the schema maximum).
  return canonicalDecimal(exactDecimal(amount)) === normalized ? amount : null;
}

/** Keep malformed text and its typing locale visible until explicitly corrected. */
export type AmountDraft = { raw: string; lang: Language };

export function reformatAmountDraft(draft: AmountDraft, lang: Language, baseline?: number): AmountDraft {
  const value = parseExactAmount(draft.raw, draft.lang, baseline);
  return value === null ? draft : { raw: formatExactAmount(value, lang), lang };
}

/** Optional amounts distinguish genuinely blank input from malformed nonblank input and zero. */
export type OptionalAmount =
  | { kind: 'blank' }
  | { kind: 'invalid' }
  | { kind: 'value'; value: number };

export function parseOptionalAmount(draft: AmountDraft, baseline?: number): OptionalAmount {
  if (draft.raw.trim() === '') return { kind: 'blank' };
  const value = parseExactAmount(draft.raw, draft.lang, baseline);
  return value === null ? { kind: 'invalid' } : { kind: 'value', value };
}
