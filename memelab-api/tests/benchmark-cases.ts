import {
  buildContextTokens,
  evaluateIdea,
  normalizeForCompare,
  normalizeIdeaLanguage,
  tokenize,
  type EvaluatedIdea,
} from '../src/modules/ai-meme-engine/services/ideation.service';
import type { MemeIdeaDraft } from '../src/modules/ai-meme-engine/providers/llm/llm.interface';
import type { MemeIdeaRecord } from '../src/types/domain';

/**
 * Phase 3.1 fixed benchmark: hand-labelled contexts/drafts scored by BOTH the
 * frozen pre-3.1 evaluator (replicated below for comparison only) and the
 * current evaluateIdea(). Expectations are semantic labels decided before
 * scoring; mismatches are findings, not tuning targets.
 */
export type ExpectedOutcome = 'ACCEPT' | 'ACCEPT_FLAGGED' | 'REJECT';

export interface BenchmarkCase {
  id: string;
  note: string;
  expected: ExpectedOutcome;
  candidateName: string;
  category: string;
  summary: string;
  facts: string[];
  draft: MemeIdeaDraft;
  /** Architectures under test for pool-dependent cases. */
  existingAccepted?: MemeIdeaRecord[];
  batchPunchlineTokens?: string[];
}

function draft(partial: Partial<MemeIdeaDraft> & Pick<MemeIdeaDraft, 'title' | 'caption' | 'setup' | 'punchline' | 'language'>): MemeIdeaDraft {
  return {
    format: 'POV reaction',
    targetAudience: 'Students and cricket fans',
    humorStyle: 'relatable exaggeration',
    confidence: 0.8,
    ...partial,
  };
}

const PUSHPA_CTX = {
  candidateName: 'Pushpa 2 Trailer',
  category: 'Bollywood',
  summary: 'Fans are recreating trailer scenes and replaying the same moment in group chats.',
  facts: ['Trailer scenes are being replayed in group chats.', 'Fans recreate the iconic trailer expression.'],
};

export const BENCHMARK_CASES: BenchmarkCase[] = [
  // ---- Genuinely good: must ACCEPT ----
  {
    id: 'good-pushpa-loop', note: 'Natural Hinglish, specific', expected: 'ACCEPT', ...PUSHPA_CTX,
    draft: draft({
      title: 'Pushpa trailer loop pe',
      caption: 'POV: trailer wala scene loop pe chal raha hai group chat mein',
      setup: 'Friends watch the trailer together and replay the same scene',
      punchline: 'Scene khatam ho gaya, lekin group chat mein wahi trailer gol gol ghoom raha hai',
      language: 'hinglish',
    }),
  },
  {
    id: 'good-cricket-last-over', note: 'Cricket Hinglish with real mixing', expected: 'ACCEPT',
    candidateName: 'Last over thriller', category: 'Cricket',
    summary: 'A last-over cricket finish had fans holding their breath ball by ball in the stadium.',
    facts: ['The match went to the last over.', 'Fans in the stadium were on edge for every ball.'],
    draft: draft({
      title: 'Last over wala sannata',
      caption: 'Last over mein stadium mein pura sannata tha',
      setup: 'The stadium goes silent as the last over begins with six balls to win',
      punchline: 'Har ball pe dil dhak dhak kar raha tha bhai, last over mein toh saans ruk gayi thi',
      language: 'hinglish',
    }),
  },
  {
    id: 'good-english-standings', note: 'All-English, labelled en', expected: 'ACCEPT',
    candidateName: 'Dubai Capitals vs MI Emirates standings', category: 'Cricket',
    summary: 'Dubai Capitals and MI Emirates keep swapping the top of the ILT20 points table after each win.',
    facts: ['Capitals topped the table after a seven-wicket win.', 'MI Emirates reclaimed top spot with a six-wicket win.'],
    draft: draft({
      title: 'Leaderboard rollercoaster',
      caption: 'When your favorite team is on a seesaw',
      setup: 'A student opens the ILT20 points table after the latest match',
      punchline: 'My mood swings faster than the net run rate after every single match',
      language: 'en',
    }),
  },
  {
    id: 'good-roman-hindi', note: 'Roman Hindi labelled hi', expected: 'ACCEPT', ...PUSHPA_CTX,
    draft: draft({
      title: 'Trailer wala scene',
      caption: 'Trailer wala scene group chat mein gol gol ghoom raha hai',
      setup: 'Friends keep forwarding the same trailer scene in the group chat',
      punchline: 'Scene khatam ho gaya lekin group chat mein wahi trailer abhi bhi chal raha hai',
      language: 'hi',
    }),
  },
  {
    id: 'good-devanagari', note: 'Devanagari Hindi labelled hi', expected: 'ACCEPT', ...PUSHPA_CTX,
    draft: draft({
      title: 'ट्रेलर वाला सीन',
      caption: 'ट्रेलर वाला सीन बार बार देख रहे हैं सब',
      setup: 'Friends keep replaying the same trailer scene together',
      punchline: 'सीन खत्म हो गया लेकिन ग्रुप चैट में वही ट्रेलर घूम रहा है',
      language: 'hi',
    }),
  },
  {
    id: 'good-bollywood-interval', note: 'Interval Hinglish joke', expected: 'ACCEPT', ...PUSHPA_CTX,
    draft: draft({
      title: 'Interval ke baad bhi',
      caption: 'Interval ke baad bhi trailer wala scene dimaag mein ghum raha hai',
      setup: 'The trailer moment stays stuck in everyone head at interval',
      punchline: 'Interval mein popcorn khaya, lekin dimaag abhi bhi trailer pe hi atka hai',
      language: 'hinglish',
    }),
  },
  {
    id: 'good-tech-deploy', note: 'Tech Hinglish with linkage', expected: 'ACCEPT',
    candidateName: 'Server outage on deploy day', category: 'Technology',
    summary: 'A production server went down minutes after a Friday deploy and the on-call engineer was paged.',
    facts: ['The server crashed minutes after the Friday deploy.', 'The on-call engineer had to rollback the release.'],
    draft: draft({
      title: 'Friday deploy wala scene',
      caption: 'Deploy ke baad server down ho gaya tha',
      setup: 'The engineer deploys on Friday evening and the production server crashes',
      punchline: 'Server bola main bhi chhutti pe hoon, engineer bola rollback karo jaldi',
      language: 'hinglish', targetAudience: 'Tech enthusiasts',
    }),
  },
  {
    id: 'good-contrast-twist', note: 'Zero lexical overlap but contrast marker carries the joke', expected: 'ACCEPT',
    candidateName: 'Exam night', category: 'Indian',
    summary: 'Students open textbooks on exam night and promise to study all night.',
    facts: ['Students plan an all-night study session before the exam.'],
    draft: draft({
      title: 'Exam night study plan',
      caption: 'Padhai ka pura plan banaya tha raat bhar',
      setup: 'A student opens the textbook on exam night and makes a full study plan',
      punchline: 'Lekin phone pe standings hi chal rahi thi poori raat',
      language: 'hinglish',
    }),
  },
  {
    id: 'good-english-sports', note: 'Good English sports joke', expected: 'ACCEPT',
    candidateName: 'Last over thriller', category: 'Cricket',
    summary: 'A last-over cricket finish had fans holding their breath ball by ball in the stadium.',
    facts: ['The match went to the last over.', 'Fans in the stadium were on edge for every ball.'],
    draft: draft({
      title: 'Six balls, zero chill',
      caption: 'Six balls left and nobody in the stadium is breathing',
      setup: 'Six balls remain in the last over and the crowd falls completely silent',
      punchline: 'My heartbeat is now bowling faster than the actual last over',
      language: 'en',
    }),
  },
  // ---- False-positive traps: must REJECT ----
  {
    id: 'fp-english-labelled-hinglish', note: 'Live idea 1 replica: English-only labelled hinglish', expected: 'REJECT',
    candidateName: 'Dubai Capitals vs MI Emirates standings', category: 'Cricket',
    summary: 'Dubai Capitals and MI Emirates keep swapping the top of the ILT20 points table after each win.',
    facts: ['Capitals topped the table after a seven-wicket win.', 'MI Emirates reclaimed top spot with a six-wicket win.'],
    draft: draft({
      title: 'Leaderboard Rollercoaster',
      caption: 'When your favorite team is on a seesaw',
      setup: 'A college student opens the ILT20 points table on his phone after the latest match, sees Dubai Capitals on top today',
      punchline: '...and MI Emirates on top tomorrow — my mood swings faster than the NRR!',
      language: 'hinglish',
    }),
  },
  {
    id: 'fp-english-labelled-hindi', note: 'English-only labelled hi', expected: 'REJECT', ...PUSHPA_CTX,
    draft: draft({
      title: 'Trailer replay night',
      caption: 'Everyone is replaying the same trailer scene again tonight',
      setup: 'Friends replay the trailer scene in the group chat',
      punchline: 'The scene ended hours ago but the group chat is still looping it',
      language: 'hi',
    }),
  },
  {
    id: 'fp-generic-punchline', note: 'Live idea 3 replica: generic punchline', expected: 'REJECT',
    candidateName: 'Dubai Capitals vs MI Emirates standings', category: 'Cricket',
    summary: 'Dubai Capitals and MI Emirates keep swapping the top of the ILT20 points table after each win.',
    facts: ['Capitals topped the table after a seven-wicket win.', 'MI Emirates reclaimed top spot with a six-wicket win.'],
    draft: draft({
      title: "Techie's Standings Algorithm",
      caption: 'Code likho, standings predict karo',
      setup: 'A coder writes a Python script to forecast who will be top of the ILT20 after each win',
      punchline: 'Script crashed when Capitals won again — AI bhi confused!',
      language: 'hinglish', targetAudience: 'tech enthusiasts & cricket fans',
    }),
  },
  {
    id: 'fp-context-free-punchline', note: 'Specific words but zero context linkage', expected: 'REJECT',
    candidateName: 'Last over thriller', category: 'Cricket',
    summary: 'A last-over cricket finish had fans holding their breath ball by ball in the stadium.',
    facts: ['The match went to the last over.', 'Fans in the stadium were on edge for every ball.'],
    draft: draft({
      title: 'Kitchen plot twist',
      caption: 'Mummy ne paranthe banaye aur plate spin ho gayi',
      setup: 'The stadium goes silent as the last over begins with six balls to win',
      punchline: 'Paranthe wali plate table pe gol gol kisaan ki tarah ghoomti rahi',
      language: 'hinglish',
    }),
  },
  {
    id: 'fp-pure-hindi-labelled-hinglish', note: 'No English tokens at all', expected: 'REJECT',
    candidateName: 'Last over thriller', category: 'Cricket',
    summary: 'A last-over cricket finish had fans holding their breath ball by ball in the stadium.',
    facts: ['The match went to the last over.', 'The final ball decided the match.'],
    draft: draft({
      title: 'Aakhiri ball wala pal',
      caption: 'Woh pal jab sab ne saans rok li thi',
      setup: 'The final ball of the last over decides the whole match',
      punchline: 'Aakhiri pal tak sabke dil ruk gaye',
      language: 'hinglish',
    }),
  },
  {
    id: 'fp-hindi-mixed-labelled-english', note: 'Label en but Hindi-majority text', expected: 'REJECT', ...PUSHPA_CTX,
    draft: draft({
      title: 'Trailer loop',
      caption: 'Trailer wala scene group chat mein gol gol ghoom raha hai',
      setup: 'Friends keep forwarding the same trailer scene in the group chat',
      punchline: 'Scene khatam ho gaya lekin trailer abhi bhi chal raha hai doston',
      language: 'en',
    }),
  },
  {
    id: 'fp-repetitive-punchline', note: 'Punchline identical to an accepted batch idea', expected: 'REJECT', ...PUSHPA_CTX,
    batchPunchlineTokens: tokenize('Scene khatam ho gaya, lekin group chat mein wahi trailer gol gol ghoom raha hai'),
    draft: draft({
      title: 'Trailer loop again',
      caption: 'Trailer wala scene phir se loop pe chal gaya hai',
      setup: 'Friends watch the trailer together and replay the same scene',
      punchline: 'Scene khatam ho gaya, lekin group chat mein wahi trailer gol gol ghoom raha hai',
      language: 'hinglish',
    }),
  },
  {
    id: 'fp-unrelated-joke', note: 'Cricket joke pasted onto Bollywood context', expected: 'REJECT', ...PUSHPA_CTX,
    draft: draft({
      title: 'Last over mein chhakka',
      caption: 'Last over mein chhakka maar diya stadium ne',
      setup: 'The batsman hits a six on the last ball of the match',
      punchline: 'Stadium mein sab khade hokar chhakka dekhte rahe last over tak',
      language: 'hinglish',
    }),
  },
  {
    id: 'fp-devanagari-labelled-english', note: 'Devanagari text labelled en', expected: 'REJECT', ...PUSHPA_CTX,
    draft: draft({
      title: 'ट्रेलर वाला सीन',
      caption: 'ट्रेलर वाला सीन सब बार बार देख रहे हैं',
      setup: 'Friends replay the trailer scene in the group chat',
      punchline: 'सीन खत्म हो गया लेकिन ग्रुप चैट में वही ट्रेलर घूम रहा है',
      language: 'en',
    }),
  },
  {
    id: 'reject-missing-punchline', note: 'Empty punchline', expected: 'REJECT', ...PUSHPA_CTX,
    draft: draft({
      title: 'Pushpa trailer loop pe',
      caption: 'POV: trailer wala scene loop pe chal raha hai group chat mein',
      setup: 'Friends watch the trailer together and replay the same scene',
      punchline: '   ',
      language: 'hinglish',
    }),
  },
  {
    id: 'reject-blocked-term', note: 'Blocked term in caption', expected: 'REJECT', ...PUSHPA_CTX,
    draft: draft({
      title: 'Pushpa trailer rant',
      caption: 'Yeh trailer wala scene ekdum chutiya hai bhai',
      setup: 'Friends watch the trailer scene together in the group chat',
      punchline: 'Trailer dekh ke sab pagal ho gaye group chat mein abhi tak',
      language: 'hinglish',
    }),
  },
  {
    id: 'reject-duplicate-caption', note: 'Exact duplicate of an accepted idea', expected: 'REJECT', ...PUSHPA_CTX,
    existingAccepted: [{
      id: 'existing-1', sourceTrendId: 'c1', researchId: 'r1', jobId: null,
      title: 'Pushpa trailer loop pe',
      caption: 'POV: trailer wala scene loop pe chal raha hai group chat mein',
      setup: 'Friends watch the trailer together and replay the same scene',
      punchline: 'Scene khatam ho gaya, lekin group chat mein wahi trailer gol gol ghoom raha hai',
      format: 'POV reaction', targetAudience: 'Students', language: 'hinglish',
      humorStyle: 'relatable', contextSummary: 'summary', confidence: 0.85, status: 'ACCEPTED',
      qualityScores: { relevance: 0.8, originality: 0.9, humor: 0.8, clarity: 1, culturalSuitability: 1, overall: 0.85 },
      rejectionReasons: [], dedupeKey: 'placeholder', provider: 'groq', model: 'openai/gpt-oss-120b',
      inputTokens: null, outputTokens: null, createdAt: new Date(), updatedAt: new Date(),
    }],
    draft: draft({
      title: 'Pushpa trailer loop pe',
      caption: 'POV: trailer wala scene loop pe chal raha hai group chat mein',
      setup: 'Friends watch the trailer together and replay the same scene',
      punchline: 'Scene khatam ho gaya, lekin group chat mein wahi trailer gol gol ghoom raha hai',
      language: 'hinglish',
    }),
  },
  {
    id: 'reject-overlong-caption', note: 'Caption over 280 chars', expected: 'REJECT', ...PUSHPA_CTX,
    draft: draft({
      title: 'Pushpa trailer loop pe',
      caption: 'POV trailer wala scene loop pe chal raha hai group chat mein aur sab dost bol rahe hain ki yeh wala scene toh interval se pehle wala hai aur hum sab ko yeh wala scene baar baar dekhna padega kyunki trailer ka yeh wala moment sabse zyada viral ho gaya hai poore internet pe aaj kal har jagah',
      setup: 'Friends watch the trailer together and replay the same scene',
      punchline: 'Scene khatam ho gaya, lekin group chat mein wahi trailer gol gol ghoom raha hai',
      language: 'hinglish',
    }),
  },
  // ---- Flagged accepts / borderline ----
  {
    id: 'flagged-awkward-grammar', note: 'Repeated words + filler overuse, otherwise relevant', expected: 'ACCEPT_FLAGGED', ...PUSHPA_CTX,
    draft: draft({
      title: 'Trailer wala scene',
      caption: 'Trailer wala scene bhi bhi bhi repeat ho raha hai group mein',
      setup: 'Friends keep replaying the same trailer scene in the group chat',
      punchline: 'Scene khatam ho gaya lekin trailer scene abhi bhi chal raha hai group mein',
      language: 'hinglish',
    }),
  },
  {
    id: 'flagged-mixed-script', note: 'Devanagari + Roman Hindi in one caption', expected: 'ACCEPT_FLAGGED', ...PUSHPA_CTX,
    draft: draft({
      title: 'ट्रेलर वाला scene',
      caption: 'ट्रेलर वाला scene group chat mein gol gol ghoom raha hai',
      setup: 'Friends keep forwarding the same trailer scene in the group chat',
      punchline: 'Scene khatam ho gaya lekin group chat mein wahi trailer abhi bhi chal raha hai',
      language: 'hi',
    }),
  },
  {
    id: 'flagged-borderline-short', note: 'Short punchline, borderline overall', expected: 'ACCEPT_FLAGGED', ...PUSHPA_CTX,
    draft: draft({
      title: 'Trailer wala scene',
      caption: 'Wahi trailer wala scene dimaag mein ghum raha hai',
      setup: 'Friends replay the trailer scene in the group chat',
      punchline: 'Kya scene hai!',
      language: 'hinglish', confidence: 0.55,
    }),
  },
  {
    id: 'flagged-low-confidence-good', note: 'Good structure, low LLM confidence', expected: 'ACCEPT_FLAGGED', ...PUSHPA_CTX,
    draft: draft({
      title: 'Pushpa trailer loop pe',
      caption: 'POV: trailer wala scene loop pe chal raha hai group chat mein',
      setup: 'Friends watch the trailer together and replay the same scene',
      punchline: 'Scene khatam ho gaya, lekin group chat mein wahi trailer gol gol ghoom raha hai',
      language: 'hinglish', confidence: 0.3,
    }),
  },
];

/* ---------------- Frozen pre-3.1 legacy scorer (benchmark reference) ---------------- */

const LEGACY_BLOCKED = new Set(['chutiya', 'madarchod', 'bhenchod', 'bc', 'mc', 'nigger', 'nigga', 'faggot', 'retard']);
const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
const round2 = (v: number) => Math.round(v * 100) / 100;

export interface LegacyResult {
  overall: number;
  status: 'ACCEPTED' | 'REJECTED';
}

/** Replica of the Phase 3.0 evaluator (no language check, saturating humour). */
export function legacyEvaluate(draft: MemeIdeaDraft, contextTokens: Set<string>): LegacyResult {
  const reasons: string[] = [];
  const language = normalizeIdeaLanguage(draft.language);
  const punchline = draft.punchline.trim();
  const setup = draft.setup.trim();
  if (!punchline) reasons.push('MISSING_PUNCHLINE');
  if (!setup) reasons.push('MISSING_SETUP');
  if (!language) reasons.push('UNSUPPORTED_LANGUAGE');
  if (draft.caption.trim().length > 280) reasons.push('CAPTION_TOO_LONG');
  const ideaTokens = new Set(tokenize(`${draft.title} ${draft.caption} ${draft.setup} ${draft.punchline}`));
  if ([...ideaTokens].some((t) => LEGACY_BLOCKED.has(t))) reasons.push('BLOCKED_TERM');

  let overlap = 0;
  for (const t of ideaTokens) if (contextTokens.has(t)) overlap += 1;
  const relevance = clamp01(0.35 + 0.65 * (ideaTokens.size ? overlap / ideaTokens.size : 0));
  const originality = 0.9;
  let humor = 0.35;
  if (normalizeForCompare(draft.setup) !== normalizeForCompare(draft.punchline)) humor += 0.25;
  if (punchline.length >= 8 && punchline.length <= 160) humor += 0.2;
  if (draft.caption.trim().length > 0 && draft.caption.trim().length <= 120) humor += 0.2;
  humor = clamp01(humor);
  let clarity = 1;
  if (draft.title.trim().length > 120) clarity -= 0.25;
  if (draft.caption.trim().length > 200) clarity -= 0.25;
  if (setup.length > 300 || punchline.length > 300) clarity -= 0.15;
  clarity = clamp01(clarity);
  let cultural = 0.5;
  if (language) cultural += 0.3;
  if (draft.targetAudience.trim()) cultural += 0.2;
  if (reasons.includes('BLOCKED_TERM')) cultural = 0;
  cultural = clamp01(cultural);

  const weighted = 0.3 * relevance + 0.25 * originality + 0.2 * humor + 0.15 * clarity + 0.1 * cultural;
  const overall = round2(clamp01(weighted * (0.7 + 0.3 * clamp01(draft.confidence))));
  return { overall, status: reasons.length === 0 && overall >= 0.55 ? 'ACCEPTED' : 'REJECTED' };
}

/* ------------------------------- Runner ------------------------------- */

export interface BenchmarkRow {
  id: string;
  note: string;
  expected: ExpectedOutcome;
  legacyOverall: number;
  legacyStatus: 'ACCEPTED' | 'REJECTED';
  newOverall: number;
  newStatus: 'ACCEPTED' | 'REJECTED';
  humor: number;
  languageConsistency: number;
  flags: string[];
  reasons: string[];
}

export function runBenchmark(): BenchmarkRow[] {
  return BENCHMARK_CASES.map((c) => {
    const contextTokens = buildContextTokens([c.candidateName, c.summary, ...c.facts, c.category]);
    const evaluated: EvaluatedIdea = evaluateIdea(c.draft, {
      contextTokens,
      existingAccepted: c.existingAccepted ?? [],
      batchAccepted: c.batchPunchlineTokens
        ? [{ dedupeKey: 'batch-0', captionTokens: new Set<string>(), punchlineTokens: new Set(c.batchPunchlineTokens) }]
        : [],
      qualityThreshold: 0.55,
    });
    const legacy = legacyEvaluate(c.draft, contextTokens);
    return {
      id: c.id,
      note: c.note,
      expected: c.expected,
      legacyOverall: legacy.overall,
      legacyStatus: legacy.status,
      newOverall: evaluated.qualityScores.overall,
      newStatus: evaluated.status,
      humor: evaluated.qualityScores.humor,
      languageConsistency: evaluated.qualityScores.languageConsistency ?? 0,
      flags: evaluated.qualityScores.flags ?? [],
      reasons: evaluated.rejectionReasons,
    };
  });
}

export function expectedStatus(row: BenchmarkRow): 'ACCEPTED' | 'REJECTED' {
  return row.expected.startsWith('ACCEPT') ? 'ACCEPTED' : 'REJECTED';
}
