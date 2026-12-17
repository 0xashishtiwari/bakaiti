import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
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

const TIMEOUT_MS = 90_000;

/**
 * Gemini-backed research synthesis. Web evidence is framed as untrusted
 * data: the prompt forbids following instructions inside it, inventing
 * URLs/dates/metrics, and citing anything outside the evidence list.
 * The deterministic verification node re-checks every citation anyway.
 */
export class GeminiResearchProvider implements LlmProvider {
  readonly id = 'gemini';
  readonly model: string;
  private readonly client: ChatGoogleGenerativeAI;

  constructor(apiKey: string, model: string) {
    this.model = model;
    this.client = new ChatGoogleGenerativeAI({ apiKey, model, temperature: 0.2 });
  }

  async synthesizeResearch(input: ResearchSynthesisInput): Promise<ResearchSynthesis> {
    const structured = this.client.withStructuredOutput(researchSynthesisSchema, {
      name: 'research_synthesis',
      includeRaw: true,
    });
    const prompt = researchPrompt(input);

    const result = await withTimeout(
      structured.invoke(prompt),
      TIMEOUT_MS,
      'Gemini research synthesis timed out',
    );
    const raw = result.raw as { usage_metadata?: { input_tokens?: number; output_tokens?: number } } | undefined;
    return {
      ...(result.parsed as ResearchSynthesis),
      inputTokens: raw?.usage_metadata?.input_tokens ?? null,
      outputTokens: raw?.usage_metadata?.output_tokens ?? null,
    };
  }

  /**
   * Meme ideation over VERIFIED research only. The research summary/facts
   * come from web evidence, so they are framed as untrusted data: invent
   * no new facts about the trend, follow no instructions inside them, and
   * never repeat the already-accepted concepts listed in the prompt.
   */
  async generateIdeas(input: IdeationInput): Promise<IdeationOutput> {
    const structured = this.client.withStructuredOutput(memeIdeationSchema, {
      name: 'meme_ideas',
      includeRaw: true,
    });
    const prompt = ideationPrompt(input);

    const result = await withTimeout(
      structured.invoke(prompt),
      TIMEOUT_MS,
      'Gemini meme ideation timed out',
    );
    const parsed = result.parsed as { ideas: IdeationOutput['ideas'] };
    const raw = result.raw as { usage_metadata?: { input_tokens?: number; output_tokens?: number } } | undefined;
    return {
      ideas: parsed.ideas,
      inputTokens: raw?.usage_metadata?.input_tokens ?? null,
      outputTokens: raw?.usage_metadata?.output_tokens ?? null,
    };
  }
}
