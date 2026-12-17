import type { z } from 'zod';
import { withTimeout } from '../../with-timeout';
import {
  ideationPrompt,
  memeIdeationSchema,
  researchPrompt,
  researchSynthesisSchema,
  type IdeationInput,
  type IdeationOutput,
  type LlmProvider,
  type ResearchSynthesis,
  type ResearchSynthesisInput,
} from './llm.interface';

/**
 * Groq provider (OpenAI-compatible chat completions API) — primary provider
 * for BOTH research synthesis and meme ideation when GROQ_API_KEY is set
 * (selection via AI_LLM_PROVIDER / AI_IDEATION_PROVIDER, default auto).
 *
 * Structured output: tries Groq's json_schema response_format first; if the
 * 400 response indicates schema mode was rejected, retries once in
 * json_object mode. Either way the payload is validated with the same Zod
 * schemas as the Gemini provider — invalid output throws and is counted as
 * a failed generation attempt by the calling node/service.
 * 429 responses throw immediately (no retry loop against quota).
 */

const TIMEOUT_MS = 90_000;
const ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';

const STRING = { type: 'string' } as const;
const NULLABLE_STRING = { anyOf: [{ type: 'string' }, { type: 'null' }] } as const;

const IDEATION_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['ideas'],
  properties: {
    ideas: {
      type: 'array',
      minItems: 1,
      maxItems: 5,
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'title', 'caption', 'setup', 'punchline', 'format',
          'targetAudience', 'language', 'humorStyle', 'confidence',
        ],
        properties: {
          title: STRING,
          caption: STRING,
          setup: STRING,
          punchline: STRING,
          format: STRING,
          targetAudience: STRING,
          language: STRING,
          humorStyle: STRING,
          confidence: { type: 'number' },
        },
      },
    },
  },
} as const;

const RESEARCH_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'summary', 'verifiedFacts', 'citedSources', 'region', 'language',
    'category', 'confidence', 'memePotential', 'isMemeWorthy', 'explanation',
  ],
  properties: {
    summary: STRING,
    verifiedFacts: { type: 'array', maxItems: 6, items: STRING },
    citedSources: {
      type: 'array',
      maxItems: 6,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['url', 'title', 'publishedAt'],
        properties: {
          url: STRING,
          title: STRING,
          publishedAt: NULLABLE_STRING,
        },
      },
    },
    region: {
      anyOf: [{ type: 'string', enum: ['IN', 'GLOBAL'] }, { type: 'null' }],
    },
    language: NULLABLE_STRING,
    category: NULLABLE_STRING,
    confidence: { type: 'number' },
    memePotential: { type: 'number' },
    isMemeWorthy: { type: 'boolean' },
    explanation: STRING,
  },
} as const;

interface GroqChatResponse {
  choices?: Array<{ message?: { content?: string } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

type ResponseFormat =
  | { type: 'json_schema'; json_schema: { name: string; strict: boolean; schema: unknown } }
  | { type: 'json_object' };

interface StructuredResult<T> {
  data: T;
  inputTokens: number | null;
  outputTokens: number | null;
}

export class GroqProvider implements LlmProvider {
  readonly id = 'groq';
  readonly model: string;

  constructor(
    private readonly apiKey: string,
    model: string = 'openai/gpt-oss-120b',
  ) {
    this.model = model;
  }

  private async request(prompt: string, responseFormat: ResponseFormat, temperature: number): Promise<Response> {
    return fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: this.model,
        messages: [
          {
            role: 'system',
            content:
              'You are BAKAITI\'s AI meme engine. Follow the user\'s hard rules exactly and reply with JSON only.',
          },
          { role: 'user', content: prompt },
        ],
        temperature,
        response_format: responseFormat,
      }),
    });
  }

  private async structuredRequest<T>(
    prompt: string,
    opts: {
      schemaName: string;
      jsonSchema: unknown;
      schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false; error: z.ZodError } };
      temperature: number;
      label: string;
      timeoutMessage: string;
    },
  ): Promise<StructuredResult<T>> {
    return withTimeout(
      (async (): Promise<StructuredResult<T>> => {
        const schemaFormat: ResponseFormat = {
          type: 'json_schema',
          json_schema: { name: opts.schemaName, strict: true, schema: opts.jsonSchema },
        };
        let response = await this.request(prompt, schemaFormat, opts.temperature);

        // Read the error body ONCE: undici Response bodies are single-use.
        let errorText = '';
        if (!response.ok) {
          errorText = (await response.text()).slice(0, 300);
          if (response.status === 400 && /json_schema|response_format/i.test(errorText)) {
            // Schema mode unsupported/rejected for this model: plain JSON
            // mode + the same Zod validation below.
            response = await this.request(prompt, { type: 'json_object' }, opts.temperature);
            if (!response.ok) {
              errorText = (await response.text()).slice(0, 300);
            }
          } else if (response.status === 429) {
            // One bounded retry honouring Groq's own retry-after (TPM
            // windows reset within the minute; prompts here are 5-6k
            // tokens against an 8000 TPM free-tier limit). No retry when
            // no delay is parseable — surfaced immediately instead.
            const retryMatch = errorText.match(/try again in ([\d.]+)s/i);
            const retrySeconds = retryMatch ? Number(retryMatch[1]) : Number.NaN;
            if (Number.isFinite(retrySeconds) && retrySeconds <= 35) {
              await new Promise((resolve) => setTimeout(resolve, Math.ceil(retrySeconds * 1000)));
              response = await this.request(prompt, schemaFormat, opts.temperature);
              if (!response.ok) {
                errorText = (await response.text()).slice(0, 300);
              }
            }
          }
        }
        if (!response.ok) {
          const bodyText = errorText;
          if (response.status === 429) {
            throw new Error(`Groq ${opts.label} rate limit/quota (429): ${bodyText}`);
          }
          throw new Error(`Groq ${opts.label} request failed (HTTP ${response.status}): ${bodyText}`);
        }

        const data = (await response.json()) as GroqChatResponse;
        const content = data.choices?.[0]?.message?.content;
        if (typeof content !== 'string' || !content.trim()) {
          throw new Error(`Groq ${opts.label} returned empty output`);
        }

        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(content);
        } catch {
          throw new Error(`Groq ${opts.label} returned non-JSON output (invalid structured output)`);
        }
        const parsed = opts.schema.safeParse(parsedJson);
        if (!parsed.success) {
          throw new Error(
            `Groq ${opts.label} invalid structured output: ${parsed.error.issues
              .map((i) => `${i.path.join('.')}: ${i.message}`)
              .join('; ')
              .slice(0, 300)}`,
          );
        }

        return {
          data: parsed.data,
          inputTokens: data.usage?.prompt_tokens ?? null,
          outputTokens: data.usage?.completion_tokens ?? null,
        };
      })(),
      TIMEOUT_MS,
      opts.timeoutMessage,
    );
  }

  async synthesizeResearch(input: ResearchSynthesisInput): Promise<ResearchSynthesis> {
    const result = await this.structuredRequest(researchPrompt(input), {
      schemaName: 'research_synthesis',
      jsonSchema: RESEARCH_JSON_SCHEMA,
      schema: researchSynthesisSchema,
      temperature: 0.2,
      label: 'research synthesis',
      timeoutMessage: 'Groq research synthesis timed out',
    });
    return { ...result.data, inputTokens: result.inputTokens, outputTokens: result.outputTokens };
  }

  async generateIdeas(input: IdeationInput): Promise<IdeationOutput> {
    const result = await this.structuredRequest(ideationPrompt(input), {
      schemaName: 'meme_ideas',
      jsonSchema: IDEATION_JSON_SCHEMA,
      schema: memeIdeationSchema,
      temperature: 0.7,
      label: 'meme ideation',
      timeoutMessage: 'Groq meme ideation timed out',
    });
    return {
      ideas: result.data.ideas,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
    };
  }
}

/** Backwards-compatible name (Phase 3 initial wiring). */
export const GroqIdeationProvider = GroqProvider;
