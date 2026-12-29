import { describe, expect, it, vi } from 'vitest';
import {
  createDemoView,
  isDemoCopyUnsafe,
  isDemoSession,
  setDemoSession,
} from './demo';

describe('isolated demo state', () => {
  it('blocks volatile or unpersisted real edits but permits safe durable drafts', () => {
    expect(isDemoCopyUnsafe(true, true, true)).toBe(true);
    expect(isDemoCopyUnsafe(false, true, true)).toBe(true);
    expect(isDemoCopyUnsafe(true, false, false)).toBe(true);
    expect(isDemoCopyUnsafe(true, false, true)).toBe(false);
    expect(isDemoCopyUnsafe(false, false, false)).toBe(false);
  });
  it('exposes no financial mutations, handles, hydration, persistence, or export actions', () => {
    const demo = createDemoView();
    expect(Object.keys(demo.getState()).sort()).toEqual(
      [
        'activeTab',
        'data',
        'insightsRange',
        'privacyBlur',
        'setActiveTab',
        'setInsightsRange',
        'togglePrivacyBlur',
      ].sort(),
    );
    const original = JSON.stringify(demo.getState().data);
    demo.getState().setActiveTab('wealth');
    demo.getState().setInsightsRange('ALL');
    demo.getState().togglePrivacyBlur();
    expect(JSON.stringify(demo.getState().data)).toBe(original);
    expect(createDemoView().getState().activeTab).toBe('overview');
  });
  it('uses only its own scoped session marker and requires a durable marker to enter', () => {
    const values = new Map<string, string>([['other-app', 'keep']]);
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => values.set(k, v),
      removeItem: (k: string) => values.delete(k),
    });
    expect(isDemoSession()).toBe(false);
    expect(setDemoSession(true)).toBe(true);
    expect(isDemoSession()).toBe(true);
    expect(setDemoSession(false)).toBe(true);
    expect(isDemoSession()).toBe(false);
    expect(values.get('other-app')).toBe('keep');
    vi.unstubAllGlobals();
  });
  it('fails safely when session storage is unavailable', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(isDemoSession()).toBe(false);
    expect(setDemoSession(true)).toBe(false);
    vi.unstubAllGlobals();
  });
});
