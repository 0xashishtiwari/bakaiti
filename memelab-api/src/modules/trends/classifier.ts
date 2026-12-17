import type { DiscoveredTrend } from './trends.types';

export interface Classification {
  isMeme: boolean;
  category: string;
  region: 'IN' | 'GLOBAL';
  /** 0..1 confidence that this is a meme/template trend (heuristic, see notes). */
  confidence: number;
  /** Factual note built only from the input signals — never invented metrics. */
  explanation: string;
  captionSuggestions: string[];
}

/**
 * Heuristic classifier (v1 — no LLM provider is configured in this
 * deployment). It only reasons over signals present in the discovered item:
 * its title/description keywords, source type and whether an image asset is
 * attached. Scores are deliberately conservative for text-only sources
 * (Google Trends titles are usually news, not memes).
 */

const BOLLYWOOD = [
  'bollywood', 'srk', 'shah rukh', 'shahrukh', 'salman khan', 'aamir khan', 'pathaan',
  'jawan', 'pushpa', 'kgf', 'rrr movie', 'bahubali', '3 idiots', 'munna bhai',
  'animal movie', 'gadar', 'dangal', 'kabir singh', 'stree', 'bhool bhulaiyaa',
];
const CRICKET = [
  'cricket', 'ipl', 'virat', 'kohli', 'dhoni', 'rohit sharma', 'wicket', 'batting',
  'test match', 'world cup', 'sixer', 'csk', 'mi vs', 'rcb',
];
const REACTION_SIGNALS = [
  'reaction', 'pov', 'this is fine', 'distracted', 'drake', 'spiderman pointing',
  'surprised', 'mind blown', 'side eye', 'awkward', 'facepalm', 'staring',
];
const INDIAN_SIGNALS = [
  'india', 'indian', 'desi', 'mumbai', 'delhi', 'bollywood', 'cricket', 'ipl',
  'jugaad', 'auto wala', 'rickshaw', 'chai', 'aadhar', 'upi ',
];
const MEME_SIGNALS = ['meme', 'template', 'viral', 'funny', 'lol', 'dank', 'bakaiti'];
const NEWS_SIGNALS = [
  'election result', 'stock market', 'shares', 'sensex', 'nifty', 'earthquake',
  'monsoon update', 'weather forecast', 'budget 20', 'breaking news', 'court verdict',
];

const CAPTIONS: Record<string, string[]> = {
  Bollywood: ['POV: interval ke baad plot twist', 'Main character energy, side character budget'],
  Cricket: ['Last over, last ball — kenvention khaali hai', 'POV: you watched the replay 10 times'],
  Reactions: ['Me, explaining to mom why the meme is funny', 'POV: Monday after a long weekend'],
  Indian: ['Desi jugaad at its finest', 'POV: jugaad level: pro max'],
  Global: ['POV: nobody asked, everybody relates', 'Me: *does the thing anyway*'],
};

function hits(text: string, keywords: string[]): string[] {
  // Word-boundary matching so short keywords ("ipl") don't fire inside
  // unrelated words ("triple").
  return keywords.filter((k) => {
    const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`).test(text);
  });
}

export function classifyTrend(item: DiscoveredTrend): Classification {
  const text = `${item.name} ${item.description ?? ''}`.toLowerCase();
  const bollywood = hits(text, BOLLYWOOD);
  const cricket = hits(text, CRICKET);
  const reactions = hits(text, REACTION_SIGNALS);
  const indian = hits(text, INDIAN_SIGNALS);
  const memeSignals = hits(text, MEME_SIGNALS);
  const newsSignals = hits(text, NEWS_SIGNALS);

  let category = 'Global';
  if (bollywood.length > 0) category = 'Bollywood';
  else if (cricket.length > 0) category = 'Cricket';
  else if (reactions.length > 0) category = 'Reactions';
  else if (indian.length > 0) category = 'Indian';
  else if (item.source === 'IMGFLIP') category = 'Reactions';

  const region: 'IN' | 'GLOBAL' =
    item.regionHint ?? (bollywood.length > 0 || cricket.length > 0 || indian.length > 0 ? 'IN' : 'GLOBAL');

  let confidence: number;
  let isMeme: boolean;
  if (item.source === 'IMGFLIP') {
    // A curated template catalogue entry is a meme format by construction.
    confidence = 0.9;
    isMeme = true;
  } else if (item.source === 'REDDIT') {
    confidence = item.imageUrl ? 0.8 : 0.6;
    isMeme = true;
  } else {
    confidence = 0.3 + memeSignals.length * 0.15 + reactions.length * 0.1;
    if (newsSignals.length > 0 && memeSignals.length === 0) confidence = 0.15;
    confidence = Math.min(confidence, 0.85);
    isMeme = confidence >= 0.5;
  }
  if (newsSignals.length > 0 && memeSignals.length === 0 && item.source === 'GOOGLE_TRENDS') {
    isMeme = false;
  }

  const signalParts: string[] = [];
  if (bollywood.length) signalParts.push(`Bollywood cues (${bollywood.slice(0, 3).join(', ')})`);
  if (cricket.length) signalParts.push(`cricket cues (${cricket.slice(0, 3).join(', ')})`);
  if (reactions.length) signalParts.push(`reaction-format cues (${reactions.slice(0, 3).join(', ')})`);
  if (memeSignals.length) signalParts.push(`meme cues (${memeSignals.slice(0, 3).join(', ')})`);
  if (newsSignals.length && !isMeme) signalParts.push(`news cues (${newsSignals.slice(0, 3).join(', ')})`);
  const explanation =
    `${isMeme ? 'Looks like a meme format' : 'Does not look like a meme format'} from ${item.source}` +
    (signalParts.length ? ` — ${signalParts.join('; ')}` : '') +
    (item.imageUrl ? '; an image asset is attached' : '; no image asset attached') +
    '.';

  return {
    isMeme,
    category,
    region,
    confidence: Math.round(confidence * 100) / 100,
    explanation,
    captionSuggestions: CAPTIONS[category] ?? CAPTIONS['Global'] ?? [],
  };
}
