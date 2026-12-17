import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from 'pino';
import { loadConfig, type AppConfig } from '../src/config/env';
import { resolveIdeationProvider, resolveResearchProvider } from '../src/modules/ai-meme-engine/ai-meme.service';
import { GroqIdeationProvider } from '../src/modules/ai-meme-engine/providers/llm/groq.provider';
import type { IdeationInput, LlmProvider, ResearchSynthesisInput } from '../src/modules/ai-meme-engine/providers/llm/llm.interface';

const silentLogger = {
  info() {}, warn() {}, error() {}, debug() {}, trace() {}, fatal() {},
  child() { return this; },
} as unknown as Logger;

const INPUT: IdeationInput = {
  candidate: {
    id: 'c1', name: 'Messi', description: null, category: 'Sports', region: 'GLOBAL',
    source: 'GOOGLE_TRENDS', sourceUrl: null,
  },
  research: {
    researchId: 'r1',
    summary: 'Fans share Messi clips widely after the match.',
    verifiedFacts: ['Fans shared match clips widely.', 'Pages covered the match.'],
    sources: [{ url: 'https://example.com/a', title: 'A', publishedAt: '2026-12-17T00:00:00.000Z' }],
    category: 'Sports', region: 'GLOBAL', language: 'en', confidence: 0.8, memePotential: 0.7,
  },
  count: 1,
  existingConcepts: [],
};

const VALID_IDEA = {
  title: 'Messi last minute',
  caption: 'Last minute goal dekh ke dost bole ek aur replay',
  setup: 'Friends watch the last-minute goal together',
  punchline: 'Replay count paanch ho gaya, imagination abhi bhi wahi gol pe atki hai',
  format: 'Replay confession',
  targetAudience: 'Football fans',
  language: 'hinglish',
  humorStyle: 'relatable exaggeration',
  confidence: 0.85,
};

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  } as unknown as Response;
}

function chatBody(content: unknown) {
  return {
    choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }],
    usage: { prompt_tokens: 321, completion_tokens: 123 },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GroqIdeationProvider', () => {
  it('parses strict json_schema output and reports token usage', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => jsonResponse(chatBody({ ideas: [VALID_IDEA] })));
    vi.stubGlobal('fetch', fetchMock);
    const provider = new GroqIdeationProvider('test-key');

    const out = await provider.generateIdeas(INPUT);

    expect(provider.id).toBe('groq');
    expect(provider.model).toBe('openai/gpt-oss-120b');
    expect(out.ideas).toHaveLength(1);
    expect(out.ideas[0]?.title).toBe('Messi last minute');
    expect(out.inputTokens).toBe(321);
    expect(out.outputTokens).toBe(123);

    const init = fetchMock.mock.calls[0]?.[1] as unknown as RequestInit;
    const body = JSON.parse(init.body as string) as {
      model: string;
      response_format: { type: string; json_schema?: { name: string } };
    };
    expect(body.model).toBe('openai/gpt-oss-120b');
    expect(body.response_format.type).toBe('json_schema');
    expect(body.response_format.json_schema?.name).toBe('meme_ideas');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer test-key');
  });

  it('falls back to json_object mode when json_schema is rejected (400)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse('response_format json_schema not supported', 400))
      .mockResolvedValueOnce(jsonResponse(chatBody({ ideas: [VALID_IDEA] })));
    vi.stubGlobal('fetch', fetchMock);
    const provider = new GroqIdeationProvider('test-key');

    const out = await provider.generateIdeas(INPUT);

    expect(out.ideas).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse((fetchMock.mock.calls[1]?.[1] as unknown as RequestInit).body as string) as {
      response_format: { type: string };
    };
    expect(secondBody.response_format.type).toBe('json_object');
  });

  it('throws a counted rate-limit error on 429 without retrying', async () => {
    const fetchMock = vi.fn(async () => jsonResponse('Rate limit reached', 429));
    vi.stubGlobal('fetch', fetchMock);
    const provider = new GroqIdeationProvider('test-key');

    await expect(provider.generateIdeas(INPUT)).rejects.toThrow(/429|rate limit/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries once after a parseable TPM 429 retry-after, then succeeds', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse('Rate limit reached. Please try again in 0.01s.', 429))
      .mockResolvedValueOnce(jsonResponse(chatBody({ ideas: [VALID_IDEA] })));
    vi.stubGlobal('fetch', fetchMock);
    const provider = new GroqIdeationProvider('test-key');

    const out = await provider.generateIdeas(INPUT);

    expect(out.ideas).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('throws on non-JSON model output', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(chatBody('not json at all'))));
    const provider = new GroqIdeationProvider('test-key');

    await expect(provider.generateIdeas(INPUT)).rejects.toThrow(/non-JSON|invalid structured output/i);
  });

  it('throws on JSON that fails Zod validation (missing punchline)', async () => {
    const bad = { ...VALID_IDEA, punchline: '' };
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(chatBody({ ideas: [bad] }))));
    const provider = new GroqIdeationProvider('test-key');

    await expect(provider.generateIdeas(INPUT)).rejects.toThrow(/invalid structured output/i);
  });

  it('throws on other HTTP errors with status', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse('model not found', 404)));
    const provider = new GroqIdeationProvider('test-key', 'openai/nope');

    await expect(provider.generateIdeas(INPUT)).rejects.toThrow(/HTTP 404/);
  });

  it('reads a real single-use error body only once (no Body-unusable mask)', async () => {
    let reads = 0;
    const singleUseResponse = {
      ok: false,
      status: 500,
      json: async () => ({}),
      text: async () => {
        reads += 1;
        if (reads > 1) throw new TypeError('Body is unusable: Body has already been read');
        return 'internal error';
      },
    } as unknown as Response;
    vi.stubGlobal('fetch', vi.fn(async () => singleUseResponse));
    const provider = new GroqIdeationProvider('test-key');

    await expect(provider.generateIdeas(INPUT)).rejects.toThrow(/HTTP 500/);
    expect(reads).toBe(1);
  });
});

const RESEARCH_INPUT: ResearchSynthesisInput = {
  candidate: {
    id: 'c1', name: 'Messi', description: null, category: 'Sports', region: 'GLOBAL',
    source: 'GOOGLE_TRENDS', sourceUrl: null,
  },
  evidence: [
    { url: 'https://a.example/1', title: 'Match report', snippet: 'Fans shared clips.', content: null, publishedDate: '2026-12-17T00:00:00.000Z' },
    { url: 'https://b.example/2', title: 'Reaction roundup', snippet: 'Memes spread.', content: null, publishedDate: '2026-12-17T00:00:00.000Z' },
  ],
};

const VALID_SYNTHESIS = {
  summary: 'A viral match moment fans are remixing.',
  verifiedFacts: ['Fans shared match clips widely.', 'Pages covered the moment within a day.'],
  citedSources: [
    { url: 'https://a.example/1', title: 'Match report', publishedAt: '2026-12-17T00:00:00.000Z' },
    { url: 'https://b.example/2', title: 'Reaction roundup', publishedAt: '2026-12-17T00:00:00.000Z' },
  ],
  region: 'GLOBAL',
  language: 'en',
  category: 'Sports',
  confidence: 0.85,
  memePotential: 0.75,
  isMemeWorthy: true,
  explanation: 'Remixable viral moment with fresh coverage.',
};

describe('GroqProvider.synthesizeResearch', () => {
  it('parses and Zod-validates a structured synthesis', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(chatBody(VALID_SYNTHESIS))));
    const provider = new GroqIdeationProvider('test-key');

    const out = await provider.synthesizeResearch(RESEARCH_INPUT);

    expect(out.summary).toContain('viral match moment');
    expect(out.citedSources).toHaveLength(2);
    expect(out.confidence).toBe(0.85);
  });

  it('throws on 429 without retrying', async () => {
    const fetchMock = vi.fn(async () => jsonResponse('Rate limit reached', 429));
    vi.stubGlobal('fetch', fetchMock);
    const provider = new GroqIdeationProvider('test-key');

    await expect(provider.synthesizeResearch(RESEARCH_INPUT)).rejects.toThrow(/429|rate limit/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('throws on Zod-invalid synthesis output', async () => {
    const bad = { ...VALID_SYNTHESIS, confidence: 2 };
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(chatBody(bad))));
    const provider = new GroqIdeationProvider('test-key');

    await expect(provider.synthesizeResearch(RESEARCH_INPUT)).rejects.toThrow(/invalid structured output/i);
  });
});

function fakeProvider(id: string): LlmProvider {
  return {
    id,
    model: `${id}-model`,
    synthesizeResearch: async () => VALID_SYNTHESIS,
    generateIdeas: async () => ({ ideas: [], inputTokens: null, outputTokens: null }),
  };
}

describe('provider selection (auto/groq/gemini)', () => {
  function configWith(env: Record<string, string>): AppConfig {
    return loadConfig({
      NODE_ENV: 'test',
      JWT_SECRET: 'test-secret-at-least-32-characters-long',
      DATABASE_URL: 'postgresql://memelab:memelab@localhost:55432/memelab_test',
      ...env,
    } as NodeJS.ProcessEnv);
  }

  it('auto picks Groq when keyed, for both research and ideation', () => {
    const config = configWith({ GROQ_API_KEY: 'gsk_test', GEMINI_API_KEY: 'gem-key' });
    const providers = { groq: fakeProvider('groq'), gemini: fakeProvider('gemini') };
    expect(resolveResearchProvider(config, providers, silentLogger)?.id).toBe('groq');
    expect(resolveIdeationProvider(config, providers, silentLogger)?.id).toBe('groq');
  });

  it('auto falls back to Gemini when no Groq key', () => {
    const config = configWith({ GEMINI_API_KEY: 'gem-key' });
    const providers = { groq: null, gemini: fakeProvider('gemini') };
    expect(resolveResearchProvider(config, providers, silentLogger)?.id).toBe('gemini');
    expect(resolveIdeationProvider(config, providers, silentLogger)?.id).toBe('gemini');
  });

  it('explicit groq with no key disables instead of silently using Gemini', () => {
    const config = configWith({ GEMINI_API_KEY: 'gem-key', AI_LLM_PROVIDER: 'groq', AI_IDEATION_PROVIDER: 'groq' });
    const providers = { groq: null, gemini: fakeProvider('gemini') };
    expect(resolveResearchProvider(config, providers, silentLogger)).toBeNull();
    expect(resolveIdeationProvider(config, providers, silentLogger)).toBeNull();
  });

  it('explicit gemini ignores a configured Groq provider', () => {
    const config = configWith({ GROQ_API_KEY: 'gsk_test', AI_LLM_PROVIDER: 'gemini', AI_IDEATION_PROVIDER: 'gemini' });
    const providers = { groq: fakeProvider('groq'), gemini: fakeProvider('gemini') };
    expect(resolveResearchProvider(config, providers, silentLogger)?.id).toBe('gemini');
    expect(resolveIdeationProvider(config, providers, silentLogger)?.id).toBe('gemini');
  });
});
