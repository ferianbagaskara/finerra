import { z } from 'zod';
import {
  DEFAULT_CURRENCY,
  SUPPORTED_CURRENCIES,
  type CurrencyCode,
} from './currency';
import { isValidISODate } from './dates';
import type { FinerraData } from './types';
import { isValidPlanLife, MAX_USEFUL_LIFE_MONTHS } from './selfPlan';

// Disable Zod v4 JIT (`new Function`) BEFORE any schema is created so strict CSP
// (`script-src 'self'`, no `'unsafe-eval'`) never triggers eval warnings.
z.config({ jitless: true });

export const MAX_FINERRA_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_FINERRA_AMOUNT = 1e15;
export const MAX_SNAPSHOT_NOTE_LENGTH = 200;

/**
 * Normalizes a snapshot note: trims whitespace, omits empty values,
 * and caps length at MAX_SNAPSHOT_NOTE_LENGTH (200 chars).
 */
export function normalizeSnapshotNote(
  raw: string | null | undefined,
): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().slice(0, MAX_SNAPSHOT_NOTE_LENGTH);
  return trimmed.length > 0 ? trimmed : undefined;
}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function stripDangerousKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripDangerousKeys);
  }
  if (value !== null && typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (DANGEROUS_KEYS.has(key)) continue;
      clean[key] = stripDangerousKeys(entry);
    }
    return clean;
  }
  return value;
}

const ISODateSchema = z
  .string()
  .refine(isValidISODate, { message: 'Expected valid YYYY-MM-DD calendar date' });

const LiquidityTierSchema = z.enum(['full_liquid', 'semi_liquid', 'non_liquid']);

const CurrencyCodeSchema = z.enum(SUPPORTED_CURRENCIES);

const FinerraMetaSchema = z.looseObject({
  revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  updatedAt: z.string().min(1),
  currency: CurrencyCodeSchema.optional().default(DEFAULT_CURRENCY),
});

const AccountSchema = z.looseObject({
  id: z.string().min(1),
  name: z.string().min(1),
  tier: LiquidityTierSchema,
  category: z.string().optional(),
  maturityDate: ISODateSchema.optional(),
  createdAt: ISODateSchema.optional(),
});

/**
 * Scans raw RFC 8259 JSON text and rejects duplicate object member names at any
 * nesting depth (decoding escape sequences so `"\u0061"` and `"a"` collide).
 */
export function assertNoDuplicateJsonKeys(
  rawText: string,
  sourceLabel?: string,
): void {
  const len = rawText.length;
  let i = 0;

  type Container =
    | { kind: 'object'; keys: Set<string>; expect: 'key_or_end' | 'colon' | 'value' | 'comma_or_end' }
    | { kind: 'array'; expect: 'value_or_end' | 'comma_or_end' };

  const stack: Container[] = [];

  const fail = (message: string): never => {
    const label = sourceLabel ? ` in "${sourceLabel}"` : '';
    throw new Error(`Invalid JSON${label}: ${message}`);
  };

  const readStringToken = (): string => {
    const start = i;
    i += 1; // skip opening quote
    while (i < len) {
      const ch = rawText.charCodeAt(i);
      if (ch === 0x5c /* \ */) {
        i += 2;
        continue;
      }
      if (ch === 0x22 /* " */) {
        i += 1;
        const token = rawText.slice(start, i);
        try {
          return JSON.parse(token) as string;
        } catch {
          return fail('Invalid string escape sequence');
        }
      }
      if (ch < 0x20) {
        return fail('Unescaped control character in string');
      }
      i += 1;
    }
    return fail('Unterminated string');
  };

  const skipPrimitive = () => {
    while (i < len) {
      const ch = rawText.charCodeAt(i);
      if (
        ch === 0x20 ||
        ch === 0x09 ||
        ch === 0x0a ||
        ch === 0x0d ||
        ch === 0x2c ||
        ch === 0x5d ||
        ch === 0x7d ||
        ch === 0x3a
      ) {
        break;
      }
      i += 1;
    }
  };

  const markValueComplete = () => {
    const top = stack[stack.length - 1];
    if (!top) return;
    if (top.kind === 'object' && top.expect === 'value') {
      top.expect = 'comma_or_end';
    } else if (top.kind === 'array' && top.expect === 'value_or_end') {
      top.expect = 'comma_or_end';
    }
  };

  while (i < len) {
    const ch = rawText.charCodeAt(i);
    if (ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d) {
      i += 1;
      continue;
    }

    const top = stack[stack.length - 1];

    if (ch === 0x7b /* { */) {
      stack.push({ kind: 'object', keys: new Set(), expect: 'key_or_end' });
      i += 1;
      continue;
    }
    if (ch === 0x5b /* [ */) {
      stack.push({ kind: 'array', expect: 'value_or_end' });
      i += 1;
      continue;
    }
    if (ch === 0x7d /* } */) {
      if (top?.kind !== 'object') {
        fail('Unexpected "}"');
      }
      stack.pop();
      i += 1;
      markValueComplete();
      continue;
    }
    if (ch === 0x5d /* ] */) {
      if (top?.kind !== 'array') {
        fail('Unexpected "]"');
      }
      stack.pop();
      i += 1;
      markValueComplete();
      continue;
    }
    if (ch === 0x3a /* : */) {
      if (top?.kind === 'object' && top.expect === 'colon') {
        top.expect = 'value';
      }
      i += 1;
      continue;
    }
    if (ch === 0x2c /* , */) {
      if (top?.kind === 'object') {
        top.expect = 'key_or_end';
      } else if (top?.kind === 'array') {
        top.expect = 'value_or_end';
      }
      i += 1;
      continue;
    }
    if (ch === 0x22 /* " */) {
      const decoded = readStringToken();
      if (top?.kind === 'object' && top.expect === 'key_or_end') {
        if (top.keys.has(decoded)) {
          fail(`duplicate key "${decoded}"`);
        }
        top.keys.add(decoded);
        top.expect = 'colon';
      } else {
        markValueComplete();
      }
      continue;
    }

    skipPrimitive();
    markValueComplete();
  }
}

const SnapshotNoteSchema = z.string().max(MAX_SNAPSHOT_NOTE_LENGTH);

const SnapshotSchema = z.looseObject({
  id: z.string().min(1),
  accountId: z.string().min(1),
  date: ISODateSchema,
  balance: z.number().finite().min(0).max(MAX_FINERRA_AMOUNT),
  note: SnapshotNoteSchema.optional(),
  notes: z.record(z.string().min(1), SnapshotNoteSchema).optional(),
});

const SelfDebtItemSchema = z
  .looseObject({
    id: z.string().min(1),
    name: z.string().min(1),
    category: z.string().optional(),
    purchasePrice: z.number().finite().positive().max(MAX_FINERRA_AMOUNT),
    boughtDate: ISODateSchema,
    refreshDate: ISODateSchema,
    closedEarlyDate: ISODateSchema.optional(),
    resalePrice: z.number().finite().min(0).max(MAX_FINERRA_AMOUNT).optional(),
    note: z.string().optional(),
  })
  .refine((item) => item.refreshDate > item.boughtDate, {
    message: 'refreshDate must be strictly after boughtDate',
    path: ['refreshDate'],
  })
  .refine(
    (item) => !item.closedEarlyDate || item.closedEarlyDate >= item.boughtDate,
    {
      message: 'closedEarlyDate cannot be before boughtDate',
      path: ['closedEarlyDate'],
    },
  );

const SelfPlanItemSchema = z.looseObject({
  id: z.string().min(1),
  name: z.string().refine((name) => name.trim().length > 0, 'Item name is required'),
  estimatedPrice: z.number().finite().positive().max(MAX_FINERRA_AMOUNT),
  usefulLifeMonths: z.number().int().min(1).max(MAX_USEFUL_LIFE_MONTHS),
  targetDate: ISODateSchema.optional(),
  category: z.string().optional(),
  note: z.string().optional(),
}).refine(
  (item) => item.targetDate === undefined || isValidPlanLife(item.targetDate, item.usefulLifeMonths),
  { path: ['targetDate'], message: 'Target date and useful life must form a valid date range' },
);

const financeFields = {
  meta: FinerraMetaSchema,
  accounts: z.array(AccountSchema),
  snapshots: z.array(SnapshotSchema),
  selfDebtItems: z.array(SelfDebtItemSchema),
};

export const FinerraDataSchema = z.discriminatedUnion('schemaVersion', [
  z.looseObject({ schemaVersion: z.literal(1), ...financeFields }),
  z.looseObject({ schemaVersion: z.literal(2), ...financeFields, selfPlanItems: z.array(SelfPlanItemSchema) }),
])
  .superRefine((data, ctx) => {
    const accountIds = new Set<string>();
    data.accounts.forEach((acc, idx) => {
      if (accountIds.has(acc.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['accounts', idx, 'id'],
          message: `Duplicate account id "${acc.id}"`,
        });
      } else {
        accountIds.add(acc.id);
      }
    });

    const snapshotIds = new Set<string>();
    data.snapshots.forEach((snap, idx) => {
      if (snapshotIds.has(snap.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['snapshots', idx, 'id'],
          message: `Duplicate snapshot id "${snap.id}"`,
        });
      } else {
        snapshotIds.add(snap.id);
      }
      if (!accountIds.has(snap.accountId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['snapshots', idx, 'accountId'],
          message: `Snapshot "${snap.id}" references missing account "${snap.accountId}"`,
        });
      }
    });

    const selfDebtIds = new Set<string>();
    data.selfDebtItems.forEach((item, idx) => {
      if (selfDebtIds.has(item.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['selfDebtItems', idx, 'id'],
          message: `Duplicate self-debt item id "${item.id}"`,
        });
      } else {
        selfDebtIds.add(item.id);
      }
    });
    if (data.schemaVersion === 2) {
      const planIds = new Set<string>();
      data.selfPlanItems.forEach((item, idx) => {
        if (planIds.has(item.id) || selfDebtIds.has(item.id)) {
          ctx.addIssue({
            code: 'custom',
            path: ['selfPlanItems', idx, 'id'],
            message: `Duplicate or already purchased plan id "${item.id}"`,
          });
        }
        planIds.add(item.id);
      });
    }
  });

export function parseFinerraData(input: unknown): FinerraData {
  return FinerraDataSchema.parse(stripDangerousKeys(input)) as FinerraData;
}

export function safeParseFinerraData(input: unknown) {
  return FinerraDataSchema.safeParse(stripDangerousKeys(input));
}

/**
 * Safely parses and validates untrusted JSON text from disk/drop/import:
 * enforces the 10 MB byte cap, rejects duplicate object keys, strips
 * prototype-pollution keys during parse, and validates strictly against the
 * versioned (1 or 2) Zod schema (including ID uniqueness and cross-references).
 */
export function parseUntrustedFinerraJson(
  rawText: string,
  sourceLabel?: string,
): FinerraData {
  if (rawText.length > MAX_FINERRA_FILE_BYTES) {
    throw new Error('File is too large (maximum size is 10 MB).');
  }
  const byteLength = new TextEncoder().encode(rawText).byteLength;
  if (byteLength > MAX_FINERRA_FILE_BYTES) {
    throw new Error('File is too large (maximum size is 10 MB).');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText, (key, value) =>
      DANGEROUS_KEYS.has(key) ? undefined : value,
    );
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Unknown JSON parse error';
    const label = sourceLabel ? ` in "${sourceLabel}"` : '';
    throw new Error(`Invalid JSON${label}: ${detail}`);
  }

  assertNoDuplicateJsonKeys(rawText, sourceLabel);

  return parseFinerraData(parsed);
}

/**
 * Creates a clean, empty schemaVersion 1 payload for a new finance-data.json file.
 */
export function createEmptyFinanceData(
  nowIso: string = new Date().toISOString(),
  currency: CurrencyCode = DEFAULT_CURRENCY,
): FinerraData {
  return parseFinerraData({
    schemaVersion: 1,
    meta: {
      revision: 1,
      updatedAt: nowIso,
      currency,
    },
    accounts: [],
    snapshots: [],
    selfDebtItems: [],
  });
}
