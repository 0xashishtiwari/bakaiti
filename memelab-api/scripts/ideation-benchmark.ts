/**
 * Phase 3.1 benchmark runner: prints legacy vs current scoring on the fixed
 * hand-labelled cases in tests/benchmark-cases.ts. Run: npx tsx scripts/ideation-benchmark.ts
 */
import { expectedStatus, runBenchmark } from '../tests/benchmark-cases';

const rows = runBenchmark();
console.log('| case | expected | legacy | new | humor(new) | lang | flags/reasons |');
console.log('|---|---|---|---|---|---|---|');
for (const r of rows) {
  const detail = r.newStatus === 'REJECTED' ? r.reasons.join(',') : r.flags.join(',');
  console.log(
    `| ${r.id} | ${r.expected} | ${r.legacyStatus} ${r.legacyOverall.toFixed(2)} | ${r.newStatus} ${r.newOverall.toFixed(2)} | ${r.humor.toFixed(2)} | ${r.languageConsistency.toFixed(2)} | ${detail} |`,
  );
}
const fpFixed = rows.filter((r) => r.legacyStatus === 'ACCEPTED' && r.newStatus === 'REJECTED').length;
const fnIntroduced = rows.filter((r) => r.expected.startsWith('ACCEPT') && r.newStatus === 'REJECTED').length;
const legacyAccepted = rows.filter((r) => r.legacyStatus === 'ACCEPTED').length;
const newAccepted = rows.filter((r) => r.newStatus === 'ACCEPTED').length;
console.log(`\nCases: ${rows.length} | legacy accepted: ${legacyAccepted} | new accepted: ${newAccepted}`);
console.log(`False positives fixed (legacy ACCEPT -> new REJECT): ${fpFixed}`);
console.log(`False negatives introduced (expected ACCEPT -> REJECT): ${fnIntroduced}`);
console.log(`Expectation mismatches: ${rows.filter((r) => r.newStatus !== expectedStatus(r)).map((r) => r.id).join(', ') || 'none'}`);
