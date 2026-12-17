import { createHash } from 'node:crypto';
import type { Logger } from 'pino';
import type { IdeaQualityScores, MemeIdeaRecord } from '../../../types/domain';
import type {
  IdeationInput,
  IdeationOutput,
  IdeationProvider,
  MemeIdeaDraft,
} from '../providers/llm/llm.interface';

/**
 * Phase 3 ideation: LLM proposes concepts, deterministic code evaluates them.
 * No LLM is involved in scoring/dedupe, so quality gates are reproducible and
 * free. Heuristic v1 weights (tune from Phase 5 review outcomes):
 * relevance .30, originality .25, humor .20, clarity .15, cultural .10.
 */

export const IDEA_QUALITY_WEIGHTS = {
  relevance: 0.3,
  originality: 0.25,
  humor: 0.2,
  clarity: 0.15,
  culturalSuitability: 0.1,
} as const;

/** Minimal explicit blocklist (hard gate). Not exhaustive — Phase 5 human review is the backstop. */
const BLOCKED_TERMS = new Set([
  'chutiya', 'madarchod', 'bhenchod', 'bc', 'mc',
  'nigger', 'nigga', 'faggot', 'retard',
]);

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'is', 'are', 'was', 'were', 'be', 'been',
  'for', 'on', 'with', 'as', 'at', 'by', 'it', 'its', 'this', 'that', 'these', 'those',
  'you', 'your', 'yours', 'we', 'our', 'they', 'them', 'their', 'he', 'she', 'his', 'her',
  'hai', 'hain', 'ka', 'ki', 'ke', 'ko', 'mein', 'se', 'aur', 'yeh', 'woh', 'kya', 'nahi',
]);

export function normalizeForCompare(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(text: string): string[] {
  return normalizeForCompare(text)
    .split(' ')
    .filter((t) => t.length > 1 && !STOPWORDS.has(t))
    // Light plural stemming so scene==scenes, chat==chats, fan==fans match
    // across setup/context/punchline comparisons.
    .map((t) => (t.length > 3 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t));
}

export function dedupeKeyFor(title: string, caption: string): string {
  return createHash('sha256')
    .update(`${normalizeForCompare(title)}|${normalizeForCompare(caption)}`)
    .digest('hex');
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection += 1;
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

export function normalizeIdeaLanguage(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  if (value === 'en' || value === 'english') return 'en';
  if (value === 'hi' || value === 'hindi') return 'hi';
  if (value === 'hinglish') return 'hinglish';
  return null;
}

/* -------- Phase 3.1 deterministic language-consistency classifier -------- */
/*
 * The model's language label is never trusted. Caption+punchline tokens are
 * classified against disjoint Roman-Hindi / English lexicons (common loanwords
 * such as scene/trailer/group/hero count as English insertions — that IS
 * natural code-mixing) plus Devanagari script detection. Setup text is
 * excluded: it is internal description, often English even for Hindi memes.
 */
const HINDI_WORDS = new Set([
  'hai', 'hain', 'ka', 'ki', 'ke', 'ko', 'mein', 'se', 'aur', 'yeh', 'woh', 'kya', 'nahi',
  'tha', 'thi', 'ho', 'hoga', 'hogi', 'gaya', 'gayi', 'gaye', 'raha', 'rahi', 'rahe',
  'bhi', 'toh', 'lekin', 'par', 'kyunki', 'isliye', 'isiliye', 'kyun', 'kaise', 'kahan',
  'kab', 'kaun', 'kis', 'iss', 'uss', 'is', 'us', 'mera', 'meri', 'tera', 'teri', 'uska',
  'uski', 'iska', 'iski', 'hum', 'tum', 'aap', 'log', 'dost', 'yaar', 'bhai', 'acha',
  'accha', 'bahut', 'abhi', 'phir', 'kabhi', 'hamesha', 'bilkul', 'ekdum', 'pura', 'poora',
  'saara', 'sabse', 'warna', 'seedha', 'seedhi', 'ulta', 'gol', 'ghoom', 'ghum', 'likho',
  'karo', 'karna', 'dekho', 'dekh', 'bola', 'bole', 'bol', 'chal', 'chala', 'chalti',
  'wala', 'wali', 'waala', 'vaala', 'wahi', 'yahi', 'kahani', 'pyaar', 'pyar', 'mohabbat',
  'dil', 'jaan', 'zindagi', 'khushi', 'paise', 'paisa', 'kaam', 'chai', 'badhiya',
  'khatam', 'kuch', 'koi', 'sab', 'har', 'roz', 'aaj', 'kal', 'bana', 'banaya',
  'banta', 'banti', 'badal', 'badalta', 'badalti', 'hota', 'hoti', 'hote',
  'likha', 'likhi', 'padho', 'samjha', 'samjhi', 'pata', 'chala', 'chali',
  'nikla', 'nikli', 'theek', 'sahi', 'galat', 'pakka', 'pe', 'jab', 'ne', 'kar',
  'saans', 'aakhiri', 'palat', 'ruk', 'gaye', 'tak', 'sabke', 'sabki', 'baad',
  'hoon', 'jaldi', 'chhutti',
]);

const ENGLISH_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'is', 'are', 'was', 'were', 'be', 'been',
  'for', 'on', 'with', 'as', 'at', 'by', 'it', 'its', 'this', 'that', 'these', 'those',
  'you', 'your', 'yours', 'we', 'our', 'they', 'them', 'their', 'he', 'she', 'his', 'her',
  'my', 'mine', 'when', 'where', 'what', 'who', 'why', 'how', 'team', 'match', 'captain',
  'fans', 'fan', 'goal', 'win', 'won', 'lose', 'lost', 'hero', 'villain', 'episode', 'scene',
  'group', 'chat', 'trailer', 'movie', 'film', 'cricket', 'football', 'player', 'code',
  'script', 'app', 'phone', 'time', 'day', 'night', 'today', 'tomorrow', 'yesterday',
  'again', 'still', 'just', 'every', 'always', 'never', 'one', 'two', 'first', 'last',
  'new', 'old', 'big', 'small', 'love', 'life', 'world', 'people', 'man', 'woman', 'friend',
  'family', 'mom', 'dad', 'boss', 'office', 'work', 'job', 'money', 'exam', 'result', 'top',
  'leader', 'standings', 'table', 'points', 'season', 'league', 'loop', 'replay', 'video',
  'photo', 'post', 'story', 'song', 'dance', 'food', 'lunch', 'coffee', 'birthday', 'party',
  'school', 'college', 'student', 'students', 'teacher', 'class', 'home', 'house', 'car',
  'bike', 'train', 'flight', 'price', 'free', 'best', 'worst', 'good', 'bad', 'happy', 'sad',
  'angry', 'funny', 'amazing', 'awesome', 'crazy', 'confused', 'predict', 'algorithm',
  'coder', 'watch', 'watching', 'friends', 'opens', 'phone', 'mood', 'swings', 'faster',
  'ball', 'over', 'runs', 'wicket', 'innings', 'server', 'engineer', 'rollback', 'down',
  'than', 'favorite', 'favourite', 'seesaw', 'interval', 'popcorn', 'director', 'actors',
  'set', 'cut', 'change', 'forecast', 'forecasting', 'everyone', 'stuck', 'head', 'brain',
  'sleep', 'sleepy', 'wake', 'morning', 'evening', 'late', 'early', 'fast', 'slow', 'quick',
]);

export interface LanguageCounts {
  hindi: number;
  english: number;
  devanagari: number;
}

/** Classify audience-facing text (caption + punchline) by language tokens. */
export function classifyLanguageText(text: string): LanguageCounts {
  const counts: LanguageCounts = { hindi: 0, english: 0, devanagari: 0 };
  const tokens = text.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];
  for (const token of tokens) {
    if (/[\u0900-\u097F]/u.test(token)) {
      counts.devanagari += 1;
    } else if (HINDI_WORDS.has(token)) {
      counts.hindi += 1;
    } else if (ENGLISH_WORDS.has(token)) {
      counts.english += 1;
    }
    // Neutral tokens (names, numbers-as-words, unlisted loans) are ignored.
  }
  return counts;
}

export interface LanguageConsistencyResult {
  score: number;
  mismatch: boolean;
  counts: LanguageCounts;
}

/**
 * Does the actual text match the claimed label?
 * - en:      no Devanagari, Hindi share ≤ 20%
 * - hi:      Devanagari present, or Hindi-majority (≥55%) with ≥2 Hindi tokens
 * - hinglish: Hindi side ≥2 tokens AND English ≥1, Hindi share ≤ 92%
 *   (genuine mixing; pure-Hindi or pure-English both fail)
 */
export function languageConsistency(label: string | null, text: string): LanguageConsistencyResult {
  const counts = classifyLanguageText(text);
  const hindiSide = counts.hindi + counts.devanagari;
  const total = hindiSide + counts.english;
  if (!label || total === 0) return { score: 0.1, mismatch: true, counts };

  if (label === 'en') {
    const mismatch = counts.devanagari > 0 || hindiSide / total > 0.2;
    return { score: mismatch ? 0.25 : 0.9, mismatch, counts };
  }
  if (label === 'hi') {
    const pass = counts.devanagari > 0 || (counts.hindi >= 2 && hindiSide / total >= 0.55);
    return { score: pass ? (counts.devanagari > 0 ? 0.95 : 0.88) : 0.3, mismatch: !pass, counts };
  }
  // hinglish
  const pass =
    hindiSide >= 2 &&
    counts.english >= 1 &&
    hindiSide / total <= 0.92;
  const score = pass
    ? 0.85 + 0.15 * Math.min(1, Math.min(hindiSide, counts.english * 2) / 6)
    : 0.2;
  return { score, mismatch: !pass, counts };
}

const GENERIC_PUNCHLINE_PHRASES = [
  'mind blown', 'too funny', 'best day ever', 'relatable af', 'same energy',
  'ai bhi confused', 'kya hi bolun', 'mood off', 'exactly my point', 'so true',
];

const CONTRAST_MARKERS = [
  'lekin', 'par', 'magar', 'phir', 'suddenly', 'actually', 'twist', 'plot',
  'pata chala', 'turns out', 'realized', 'realised', 'instead',
  'लेकिन', 'पर', 'मगर', 'फिर',
];

export interface EvaluatedIdea {
  draft: MemeIdeaDraft;
  language: string;
  status: 'ACCEPTED' | 'REJECTED';
  qualityScores: IdeaQualityScores;
  rejectionReasons: string[];
  dedupeKey: string;
}

export interface EvaluateContext {
  /** Tokens from candidate name + verified summary/facts/category. */
  contextTokens: Set<string>;
  /** Already-persisted ACCEPTED ideas for this trend (dedupe pool). */
  existingAccepted: MemeIdeaRecord[];
  /** Ideas accepted earlier in this batch (within-batch dedupe). */
  batchAccepted: Array<{ dedupeKey: string; captionTokens: Set<string>; punchlineTokens?: Set<string> }>;
  qualityThreshold: number;
}

export function buildContextTokens(parts: Array<string | null | undefined>): Set<string> {
  const tokens = new Set<string>();
  for (const part of parts) {
    if (!part) continue;
    for (const token of tokenize(part)) tokens.add(token);
  }
  return tokens;
}

/** Deterministic quality + dedupe evaluation for one draft concept. */
export function evaluateIdea(draft: MemeIdeaDraft, ctx: EvaluateContext): EvaluatedIdea {
  const reasons: string[] = [];
  const language = normalizeIdeaLanguage(draft.language);
  const key = dedupeKeyFor(draft.title, draft.caption);

  const punchline = draft.punchline.trim();
  const setup = draft.setup.trim();
  if (!punchline) reasons.push('MISSING_PUNCHLINE');
  if (!setup) reasons.push('MISSING_SETUP');
  if (!language) reasons.push('UNSUPPORTED_LANGUAGE');
  if (draft.caption.trim().length > 280) reasons.push('CAPTION_TOO_LONG');

  const ideaText = `${draft.title} ${draft.caption} ${draft.setup} ${draft.punchline}`;
  const ideaTokens = new Set(tokenize(ideaText));
  const captionTokens = new Set(tokenize(draft.caption));

  const blocked = [...ideaTokens].some((t) => BLOCKED_TERMS.has(t));
  if (blocked) reasons.push('BLOCKED_TERM');

  // Dedupe vs accepted pool + this batch (exact key, normalized caption, or
  // near-identical caption token sets).
  const normalizedCaption = normalizeForCompare(draft.caption);
  let maxSimilarity = 0;
  const pool: Array<{ dedupeKey: string; caption: string }> = [
    ...ctx.existingAccepted.map((r) => ({ dedupeKey: r.dedupeKey, caption: r.caption })),
  ];
  let duplicate = pool.some((r) => r.dedupeKey === key || normalizeForCompare(r.caption) === normalizedCaption);
  if (!duplicate && ctx.batchAccepted.some((r) => r.dedupeKey === key)) duplicate = true;
  for (const record of ctx.existingAccepted) {
    maxSimilarity = Math.max(maxSimilarity, jaccard(captionTokens, new Set(tokenize(record.caption))));
  }
  for (const accepted of ctx.batchAccepted) {
    maxSimilarity = Math.max(maxSimilarity, jaccard(captionTokens, accepted.captionTokens));
  }
  if (!duplicate && maxSimilarity >= 0.8) duplicate = true;
  if (duplicate) reasons.push('DUPLICATE_IDEA');

  // --- Scores (0..1 each) ---
  // Relevance is measured on audience-facing text only (caption+punchline);
  // the setup is internal description and dilutes the ratio otherwise.
  const audienceTokens = new Set<string>([...captionTokens, ...new Set(tokenize(draft.punchline))]);
  let overlap = 0;
  for (const token of audienceTokens) if (ctx.contextTokens.has(token)) overlap += 1;
  const overlapRatio = audienceTokens.size > 0 ? overlap / audienceTokens.size : 0;
  const relevance = clamp01(0.35 + 0.65 * overlapRatio);

  const originality = ctx.existingAccepted.length === 0 && ctx.batchAccepted.length === 0
    ? 0.9
    : clamp01(1 - maxSimilarity);

  // --- Phase 3.1: language consistency (label never trusted) ---
  const audienceText = `${draft.caption} ${draft.punchline}`;
  const langCheck = languageConsistency(language, audienceText);
  if (language && langCheck.mismatch) reasons.push('LANGUAGE_MISMATCH');

  // --- Phase 3.1: humour v2 (multi-signal; capped below perfection) ---
  const punchlineContentTokens = new Set(tokenize(draft.punchline));
  const setupTokens = new Set(tokenize(draft.setup));
  // Specificity is vs verified CONTEXT only — a self-consistent but off-topic
  // joke (setup∩punchline high, context∩either zero) must not score as specific.
  let specificHits = 0;
  for (const token of punchlineContentTokens) if (ctx.contextTokens.has(token)) specificHits += 1;
  let specificity = punchlineContentTokens.size > 0 ? specificHits / punchlineContentTokens.size : 0;
  // Cross-script fairness: a Devanagari-majority punchline cannot lexically
  // overlap an English context; treat specificity as neutral (0.5) there
  // instead of falsely scoring every Hindi-script joke as context-free.
  const punchRawTokens = draft.punchline.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];
  const devanagariPunch = punchRawTokens.filter((t) => /[\u0900-\u097F]/u.test(t)).length;
  const devanagariMajority = punchRawTokens.length > 0 && devanagariPunch / punchRawTokens.length >= 0.5;
  if (devanagariMajority && specificity === 0) specificity = 0.5;
  const normalizedPunchline = normalizeForCompare(draft.punchline);
  // Token-boundary matching: substring hits ('par' inside 'paranthe') counted
  // as contrast markers in the first benchmark iteration — a real bug.
  const punchTokenSet = new Set(normalizedPunchline.split(' ').filter(Boolean));
  const paddedPunchline = ` ${normalizedPunchline} `;
  const hasContrast = CONTRAST_MARKERS.some((m) =>
    m.includes(' ') ? paddedPunchline.includes(` ${m} `) : punchTokenSet.has(m),
  );
  let setupOverlap = 0;
  for (const token of punchlineContentTokens) if (setupTokens.has(token)) setupOverlap += 1;
  const linkage = setupOverlap >= 1 ? 1 : hasContrast ? 0.6 : 0;

  const genericPhraseHit = GENERIC_PUNCHLINE_PHRASES.some((p) => normalizedPunchline.includes(p));
  const generic = genericPhraseHit || punchlineContentTokens.size <= 2;
  const nonGeneric = generic ? 0.3 : 1;

  const punchWordCount = draft.punchline.trim().split(/\s+/).filter(Boolean).length;
  const cadence =
    punchWordCount >= 4 && punchWordCount <= 25 ? 1
    : punchWordCount === 3 ? 0.6
    : punchWordCount === 2 ? 0.45
    : punchWordCount <= 1 ? 0.3
    : punchWordCount <= 40 ? 0.7
    : 0.5;

  let maxPunchlineSimilarity = 0;
  for (const record of ctx.existingAccepted) {
    maxPunchlineSimilarity = Math.max(
      maxPunchlineSimilarity,
      jaccard(punchlineContentTokens, new Set(tokenize(record.punchline))),
    );
  }
  for (const accepted of ctx.batchAccepted) {
    if (accepted.punchlineTokens) {
      maxPunchlineSimilarity = Math.max(maxPunchlineSimilarity, jaccard(punchlineContentTokens, accepted.punchlineTokens));
    }
  }

  const humorRaw = 0.3 * specificity + 0.25 * linkage + 0.25 * nonGeneric + 0.2 * cadence;
  const humor = clamp01(Math.min(humorRaw, 0.9) * (1 - 0.8 * maxPunchlineSimilarity));

  const contextFree = specificity === 0 && linkage === 0;
  // A cliché payoff phrase is generic even when surrounded by specific words
  // ("...— AI bhi confused!"); a ≤2-content-word punchline is generic only
  // when it also carries no context specificity.
  if (genericPhraseHit || (punchlineContentTokens.size <= 2 && specificity === 0)) {
    reasons.push('GENERIC_PUNCHLINE');
  }
  if (contextFree) reasons.push('CONTEXT_FREE_PUNCHLINE');
  if (maxPunchlineSimilarity >= 0.8) reasons.push('REPETITIVE_PUNCHLINE');
  // Off-topic: neither punchline nor setup touches the verified context.
  let setupContextHits = 0;
  for (const token of setupTokens) if (ctx.contextTokens.has(token)) setupContextHits += 1;
  if (specificity === 0 && setupContextHits === 0) reasons.push('OFF_TOPIC');

  // --- Clarity: length/typography (existing) + grammar signals (3.1) ---
  const flags: string[] = [];
  let clarity = 1;
  if (draft.title.trim().length > 120) clarity -= 0.25;
  if (draft.caption.trim().length > 200) clarity -= 0.25;
  if (setup.length > 300 || punchline.length > 300) clarity -= 0.15;
  const letters = ideaText.replace(/[^A-Za-z]/g, '');
  if (letters.length > 10) {
    const upper = letters.replace(/[^A-Z]/g, '').length;
    if (upper / letters.length > 0.7) clarity -= 0.1;
  }

  // Repeated content words WITHIN one field (caption or punchline) signal
  // awkward phrasing ("koi bhi hero ko koi bhi villain"). Cross-field repeats
  // are normal cohesion, not penalised. Consecutive reduplication ("gol gol")
  // is idiomatic and exempted by collapsing consecutive duplicates first.
  const hasWithinFieldRepeat = (fieldText: string): boolean => {
    const collapsed: string[] = [];
    for (const token of tokenize(fieldText)) {
      if (collapsed[collapsed.length - 1] !== token) collapsed.push(token);
    }
    const counts = new Map<string, number>();
    for (const token of collapsed) counts.set(token, (counts.get(token) ?? 0) + 1);
    return [...counts.values()].some((n) => n >= 2);
  };
  if (hasWithinFieldRepeat(draft.caption) || hasWithinFieldRepeat(draft.punchline)) {
    clarity -= 0.2;
    flags.push('REPEATED_WORDS');
  }
  const rawAudienceTokens = audienceText.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];
  if (rawAudienceTokens.filter((t) => t === 'bhi').length >= 3) {
    clarity -= 0.15;
    flags.push('OVERUSED_FILLER');
  }
  if (langCheck.counts.devanagari > 0 && langCheck.counts.hindi > 0) {
    clarity -= 0.2;
    flags.push('MIXED_SCRIPT');
  }
  if (contextFree) {
    clarity -= 0.2;
    flags.push('CONTEXT_FREE_PUNCHLINE');
  }
  if (generic) flags.push('GENERIC_PUNCHLINE');
  clarity = clamp01(clarity);

  let culturalSuitability: number;
  if (blocked) {
    culturalSuitability = 0;
  } else {
    culturalSuitability = clamp01(
      0.35 * langCheck.score +
        (language && !langCheck.mismatch ? 0.45 : 0.05) +
        (draft.targetAudience.trim() ? 0.2 : 0),
    );
  }

  const weighted =
    IDEA_QUALITY_WEIGHTS.relevance * relevance +
    IDEA_QUALITY_WEIGHTS.originality * originality +
    IDEA_QUALITY_WEIGHTS.humor * humor +
    IDEA_QUALITY_WEIGHTS.clarity * clarity +
    IDEA_QUALITY_WEIGHTS.culturalSuitability * culturalSuitability;
  // LLM self-confidence tempers the overall score so low-confidence
  // concepts cannot pass on surface features alone.
  const overall = clamp01(weighted * (0.7 + 0.3 * clamp01(draft.confidence)));

  const hardReasons = reasons;
  if (hardReasons.length === 0 && overall < ctx.qualityThreshold) {
    hardReasons.push('LOW_OVERALL_QUALITY');
  }

  // Review flags (persisted, non-rejecting): borderline accepts and weak
  // dimensions an admin should eyeball in the Phase 5 review queue.
  if (hardReasons.length === 0 && overall < ctx.qualityThreshold + 0.1) {
    flags.push('BORDERLINE_OVERALL');
  }
  if (relevance < 0.45) flags.push('LOW_RELEVANCE');
  if (maxPunchlineSimilarity >= 0.5) flags.push('REPETITIVE_PUNCHLINE');

  const qualityScores: IdeaQualityScores = {
    relevance: round2(relevance),
    originality: round2(originality),
    humor: round2(humor),
    clarity: round2(clarity),
    culturalSuitability: round2(culturalSuitability),
    overall: round2(overall),
    languageConsistency: round2(langCheck.score),
    flags,
  };

  return {
    draft,
    language: language ?? draft.language.trim().toLowerCase(),
    status: hardReasons.length === 0 ? 'ACCEPTED' : 'REJECTED',
    qualityScores,
    rejectionReasons: hardReasons,
    dedupeKey: key,
  };
}

export interface IdeationServiceDeps {
  llm: IdeationProvider | null;
  logger: Logger;
}

export interface IdeationOutcome {
  output: IdeationOutput;
  llmCallsUsed: number;
}

/**
 * Thin provider wrapper: one bounded LLM call per qualified trend. Failures
 * (timeout, quota, invalid structured output) throw to the node, which
 * records the error and the attempted call — no partial batch is invented.
 */
export class MemeIdeationService {
  constructor(private readonly deps: IdeationServiceDeps) {}

  get providerConfigured(): boolean {
    return this.deps.llm !== null;
  }

  get providerId(): string | null {
    return this.deps.llm?.id ?? null;
  }

  get providerModel(): string | null {
    return this.deps.llm?.model ?? null;
  }

  async generate(input: IdeationInput): Promise<IdeationOutcome> {
    if (!this.deps.llm) {
      throw new Error('LLM provider not configured for ideation');
    }
    const output = await this.deps.llm.generateIdeas(input);
    return { output, llmCallsUsed: 1 };
  }
}
