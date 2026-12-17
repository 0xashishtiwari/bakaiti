import { describe, expect, it } from 'vitest';
import { BENCHMARK_CASES, expectedStatus, runBenchmark } from './benchmark-cases';

describe('ideation quality benchmark (Phase 3.1)', () => {
  const rows = runBenchmark();

  it('covers at least 20 fixed contexts', () => {
    expect(BENCHMARK_CASES.length).toBeGreaterThanOrEqual(20);
    expect(new Set(BENCHMARK_CASES.map((c) => c.id)).size).toBe(BENCHMARK_CASES.length);
  });

  it('new evaluator matches every hand-labelled expectation', () => {
    const mismatches = rows
      .filter((r) => r.newStatus !== expectedStatus(r))
      .map((r) => `${r.id}: expected ${expectedStatus(r)} got ${r.newStatus} overall=${r.newOverall} reasons=${r.reasons.join(',')}`);
    expect(mismatches).toEqual([]);
  });

  it('ACCEPT_FLAGGED cases carry at least one review flag', () => {
    for (const row of rows.filter((r) => r.expected === 'ACCEPT_FLAGGED')) {
      expect(row.newStatus, row.id).toBe('ACCEPTED');
      expect(row.flags.length, row.id).toBeGreaterThan(0);
    }
  });

  it('fixes the known false positives the legacy scorer accepted', () => {
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const id of [
      'fp-english-labelled-hinglish',
      'fp-english-labelled-hindi',
      'fp-generic-punchline',
      'fp-context-free-punchline',
      'fp-pure-hindi-labelled-hinglish',
      'fp-hindi-mixed-labelled-english',
      'fp-devanagari-labelled-english',
    ]) {
      const row = byId.get(id);
      expect(row, id).toBeDefined();
      expect(row!.legacyStatus, `${id} legacy should have accepted (FP)`).toBe('ACCEPTED');
      expect(row!.newStatus, `${id} new should reject`).toBe('REJECTED');
    }
  });

  it('introduces no false negatives on the genuinely-good cases', () => {
    for (const row of rows.filter((r) => r.expected.startsWith('ACCEPT'))) {
      expect(row.newStatus, row.id).toBe('ACCEPTED');
    }
  });

  it('humour scores differentiate generic from specific punchlines', () => {
    const byId = new Map(rows.map((r) => [r.id, r]));
    const generic = byId.get('fp-generic-punchline')!;
    const specific = byId.get('good-pushpa-loop')!;
    // Generic punchline scores materially below a specific one (the cliché
    // phrase also hard-rejects it via GENERIC_PUNCHLINE).
    expect(generic.humor).toBeLessThan(0.65);
    expect(specific.humor).toBeGreaterThan(generic.humor);
    expect(specific.humor).toBeGreaterThanOrEqual(0.75);
    // No case saturates humour at the old 1.0 ceiling.
    for (const row of rows) expect(row.humor, row.id).toBeLessThanOrEqual(0.9);
  });
});
