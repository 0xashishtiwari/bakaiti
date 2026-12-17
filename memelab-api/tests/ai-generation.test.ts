import { randomUUID } from 'node:crypto';
import { MemorySaver } from '@langchain/langgraph';
import type { Logger } from 'pino';
import sharp from 'sharp';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildAiMemeGraph, type AiMemeGraphDepsFull } from '../src/modules/ai-meme-engine/graph/meme-graph';
import { createGenerationNode } from '../src/modules/ai-meme-engine/graph/nodes/generation.node';
import {
  MemeGenerationService,
  fitText,
  imageHashOf,
  templateRights,
  type RenderedImage,
} from '../src/modules/ai-meme-engine/services/generation.service';
import { MemeIdeationService } from '../src/modules/ai-meme-engine/services/ideation.service';
import { TrendResearchService } from '../src/modules/ai-meme-engine/services/research.service';
import { NewsSearch } from '../src/modules/ai-meme-engine/tools/news-search.tool';
import type { MemeIdeaRecord, TemplateRecord } from '../src/types/domain';
import type { DiscoverySummary } from '../src/modules/trends/trends.types';
import {
  FakeGeneratedMemeRepository,
  FakeMemeIdeaRepository,
  FakeTrendResearchRepository,
  MockCloudinaryService,
  MockLlmProvider,
  MockWebExtractClient,
  MockWebSearchClient,
  buildTestApp,
  registerUser,
} from './helpers/fakes';

const silentLogger = {
  info() {},
  warn() {},
  error() {},
  debug() {},
  trace() {},
  fatal() {},
  child() {
    return this;
  },
} as unknown as Logger;

const CANDIDATE_ID = randomUUID();
const RESEARCH_ID = randomUUID();

function makeIdea(overrides: Partial<MemeIdeaRecord> = {}): MemeIdeaRecord {
  return {
    id: randomUUID(),
    sourceTrendId: CANDIDATE_ID,
    researchId: RESEARCH_ID,
    jobId: randomUUID(),
    title: 'Last Over Thriller',
    caption: 'Last over mein stadium mein pura sannata tha',
    setup: 's',
    punchline: 'Har ball pe dil dhak dhak kar raha tha bhai',
    format: 'POV reaction',
    targetAudience: 'Students',
    language: 'hinglish',
    humorStyle: 'relatable',
    contextSummary: 'summary',
    confidence: 0.8,
    status: 'ACCEPTED',
    qualityScores: { relevance: 0.8, originality: 0.9, humor: 0.8, clarity: 1, culturalSuitability: 1, overall: 0.8 },
    rejectionReasons: null,
    dedupeKey: randomUUID(),
    provider: 'mock',
    model: 'mock-1',
    inputTokens: null,
    outputTokens: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

const HINDI_IDEA = {
  title: 'ट्रेलर वाला सीन',
  caption: 'ट्रेलर वाला सीन बार बार देख रहे हैं सब दोस्त',
  punchline: 'सीन खत्म हो गया लेकिन ग्रुप चैट में वही ट्रेलर घूम रहा है',
  language: 'hi',
};

function makeTemplate(overrides: Partial<TemplateRecord> = {}): TemplateRecord {
  return {
    id: randomUUID(),
    name: 'Cleared Template',
    imageUrl: 'https://templates.example/cleared.jpg',
    imagePublicId: null,
    category: 'Cricket',
    isActive: true,
    source: 'IMGFLIP',
    sourceUrl: null,
    attribution: 'Template via Imgflip (id 123)',
    region: 'GLOBAL',
    trendDate: new Date(),
    trendScore: 66,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function templateListStub(templates: TemplateRecord[]) {
  return {
    list: async (args: { category?: string; page: number; limit: number }) => {
      const filtered = args.category ? templates.filter((t) => t.category === args.category) : templates;
      return { templates: filtered.slice(0, args.limit), total: filtered.length };
    },
  };
}

async function solidJpeg(width = 800, height = 600): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: { r: 30, g: 80, b: 160 } },
  })
    .jpeg()
    .toBuffer();
}

function fetchReturning(buffer: Buffer, status = 200): typeof fetch {
  return (async () =>
    ({
      ok: status >= 200 && status < 300,
      status,
      arrayBuffer: async () => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
    }) as Response) as typeof fetch;
}

function generationService(templates: TemplateRecord[] = [], fetchFn?: typeof fetch): MemeGenerationService {
  return new MemeGenerationService({
    templates: templateListStub(templates),
    logger: silentLogger,
    ...(fetchFn ? { fetchFn } : {}),
  });
}

/* ------------------------------- Method C ------------------------------- */

describe('generation service: Method C typography', () => {
  it('renders a valid Hinglish typography meme (1200x1200, contrast, caption match)', async () => {
    const svc = generationService();
    const idea = makeIdea();
    const outcome = await svc.generate({ idea });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.render.method).toBe('C_TYPOGRAPHY');
    expect(outcome.render.width).toBe(1200);
    expect(outcome.render.height).toBe(1200);
    expect(outcome.render.format).toBe('png');
    expect(outcome.qualityScores.dimensionsOk).toBe(true);
    expect(outcome.qualityScores.notBlank).toBe(true);
    expect(outcome.qualityScores.textFit).toBe(true);
    expect(outcome.qualityScores.captionMatch).toBe(true);
    expect(Number(outcome.qualityScores.contrastRatio)).toBeGreaterThanOrEqual(4.5);
    expect(outcome.render.rightsStatus).toBe('ORIGINAL');
  });

  it('renders Hindi (Devanagari) typography with caption fidelity', async () => {
    const svc = generationService();
    const idea = makeIdea(HINDI_IDEA);
    const render = await svc.renderTypography(idea);
    const validation = await svc.validateRender(render, idea);
    expect(validation.valid).toBe(true);
    expect(validation.reasons).toEqual([]);
    expect(validation.scores.captionMatch).toBe(true);
    expect(validation.width).toBe(1200);
  });

  it('renders English typography', async () => {
    const svc = generationService();
    const idea = makeIdea({
      title: 'Monday Mood',
      caption: 'Alarm rings and the Monday blues hit instantly',
      punchline: 'Five more minutes turned into one more hour',
      language: 'en',
    });
    const outcome = await svc.generate({ idea });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.render.method).toBe('C_TYPOGRAPHY');
  });

  it('keeps varied palettes readable (contrast >= 4.5 for many ideas)', async () => {
    const svc = generationService();
    for (let i = 0; i < 5; i += 1) {
      const render = await svc.renderTypography(makeIdea());
      expect(render.layout.contrastRatio).toBeGreaterThanOrEqual(4.5);
    }
  });
});

/* ------------------------------ text fitting ----------------------------- */

describe('text fitting', () => {
  it('reports fits=true for normal captions and preserves every line', () => {
    const layout = fitText('Last over mein stadium mein pura sannata tha', 1040, 500, 78, 28);
    expect(layout.fits).toBe(true);
    expect(layout.lines.join(' ')).toBe('Last over mein stadium mein pura sannata tha');
  });

  it('reports fits=false when text cannot fit the box even at minimum size', () => {
    const long = Array.from({ length: 60 }, () => 'cricket').join(' ');
    const layout = fitText(long, 300, 60, 40, 24);
    expect(layout.fits).toBe(false);
  });

  it('hard-splits a single over-long word instead of overflowing the width', () => {
    const layout = fitText('a'.repeat(80), 200, 1000, 40, 20);
    for (const line of layout.lines) {
      expect(line.length).toBeLessThan(80);
    }
    expect(layout.lines.join('')).toBe('a'.repeat(80));
  });
});

/* --------------------------- quality validation --------------------------- */

describe('quality validation', () => {
  it('rejects a corrupted buffer as CORRUPT_IMAGE', async () => {
    const svc = generationService();
    const idea = makeIdea();
    const render: RenderedImage = {
      method: 'C_TYPOGRAPHY',
      buffer: Buffer.from('this is not an image at all'),
      format: 'png',
      width: 1200,
      height: 1200,
      layout: {
        caption: fitText(idea.caption, 1040, 500, 78, 28),
        punchline: fitText(idea.punchline, 1000, 300, 54, 26),
        fits: true,
        contrastRatio: 21,
        expectedWidth: 1200,
        expectedHeight: 1200,
      },
      rightsStatus: 'ORIGINAL',
      rightsBasis: null,
      attempts: [],
    };
    const validation = await svc.validateRender(render, idea);
    expect(validation.valid).toBe(false);
    expect(validation.reasons).toContain('CORRUPT_IMAGE');
  });

  it('rejects a blank solid image as BLANK_IMAGE', async () => {
    const svc = generationService();
    const idea = makeIdea();
    const buffer = await sharp({
      create: { width: 1200, height: 1200, channels: 3, background: { r: 17, g: 24, b: 39 } },
    })
      .png()
      .toBuffer();
    const render: RenderedImage = {
      method: 'C_TYPOGRAPHY',
      buffer,
      format: 'png',
      width: 1200,
      height: 1200,
      layout: {
        caption: fitText(idea.caption, 1040, 500, 78, 28),
        punchline: fitText(idea.punchline, 1000, 300, 54, 26),
        fits: true,
        contrastRatio: 21,
        expectedWidth: 1200,
        expectedHeight: 1200,
      },
      rightsStatus: 'ORIGINAL',
      rightsBasis: null,
      attempts: [],
    };
    const validation = await svc.validateRender(render, idea);
    expect(validation.valid).toBe(false);
    expect(validation.reasons).toContain('BLANK_IMAGE');
  });

  it('rejects wrong dimensions and caption mismatch deterministically', async () => {
    const svc = generationService();
    const idea = makeIdea();
    const render = await svc.renderTypography(idea);

    const wrongDims = await svc.validateRender(
      { ...render, layout: { ...render.layout, expectedWidth: 999 } },
      idea,
    );
    expect(wrongDims.reasons).toContain('WRONG_DIMENSIONS');

    const other = makeIdea({ caption: 'A completely different caption entirely' });
    const mismatch = await svc.validateRender(render, other);
    expect(mismatch.valid).toBe(false);
    expect(mismatch.reasons).toContain('CAPTION_MISMATCH');
  });
});

/* ------------------------------- rights gate ------------------------------ */

describe('template rights gate', () => {
  it('clears an admin-promoted template with provenance', () => {
    const rights = templateRights(makeTemplate());
    expect(rights.cleared).toBe(true);
    expect(rights.basis).toBe('promoted:IMGFLIP');
  });

  it('clears an operator-seeded template hosted on our own Cloudinary', () => {
    const rights = templateRights(
      makeTemplate({ source: null, sourceUrl: null, attribution: null, imagePublicId: 'memelab/templates/drake' }),
    );
    expect(rights.cleared).toBe(true);
    expect(rights.basis).toBe('operator-seeded-template');
  });

  it('never assumes an internet image without provenance is reusable', () => {
    const rights = templateRights(
      makeTemplate({ source: null, sourceUrl: null, attribution: null, imagePublicId: null }),
    );
    expect(rights.cleared).toBe(false);
  });

  it('rejects inactive templates and templates without an image', () => {
    expect(templateRights(makeTemplate({ isActive: false })).cleared).toBe(false);
    expect(templateRights(makeTemplate({ imageUrl: '' })).cleared).toBe(false);
  });
});

/* --------------------------- Method A orchestration ------------------------ */

describe('generation service: Method A templates', () => {
  it('renders onto a rights-cleared template and preserves its dimensions', async () => {
    const template = makeTemplate();
    const base = await solidJpeg(800, 600);
    const svc = generationService([template], fetchReturning(base));
    const outcome = await svc.generate({ idea: makeIdea(), researchCategory: 'Cricket' });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.render.method).toBe('A_TEMPLATE');
    expect(outcome.render.template?.id).toBe(template.id);
    expect(outcome.render.width).toBe(800);
    expect(outcome.render.height).toBe(600);
    expect(outcome.render.rightsStatus).toBe('TEMPLATE_CLEARED');
    expect(outcome.render.rightsBasis).toBe('promoted:IMGFLIP');
    expect(outcome.qualityScores.captionMatch).toBe(true);
  });

  it('skips a rights-uncleared template and falls back to typography', async () => {
    const template = makeTemplate({ source: null, sourceUrl: null, attribution: null, imagePublicId: null });
    const svc = generationService([template], fetchReturning(await solidJpeg()));
    const outcome = await svc.generate({ idea: makeIdea() });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.render.method).toBe('C_TYPOGRAPHY');
    expect(outcome.render.attempts.some((a) => a.error === 'rights not cleared')).toBe(true);
  });

  it('falls back to typography when the template asset is corrupted', async () => {
    const template = makeTemplate();
    const svc = generationService([template], fetchReturning(Buffer.from('garbage-bytes')));
    const outcome = await svc.generate({ idea: makeIdea() });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.render.method).toBe('C_TYPOGRAPHY');
    expect(outcome.render.attempts.some((a) => a.method === 'A_TEMPLATE' && a.error)).toBe(true);
  });

  it('falls back to typography when the template fetch fails (HTTP 500)', async () => {
    const template = makeTemplate();
    const svc = generationService([template], fetchReturning(Buffer.alloc(0), 500));
    const outcome = await svc.generate({ idea: makeIdea() });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.render.method).toBe('C_TYPOGRAPHY');
  });
});

/* ------------------------------ generation node ---------------------------- */

interface NodeHarness {
  node: ReturnType<typeof createGenerationNode>;
  ideaRepo: FakeMemeIdeaRepository;
  generatedRepo: FakeGeneratedMemeRepository;
  cloudinary: MockCloudinaryService;
}

function nodeHarness(opts: { templates?: TemplateRecord[]; maxMemes?: number } = {}): NodeHarness {
  const ideaRepo = new FakeMemeIdeaRepository();
  const generatedRepo = new FakeGeneratedMemeRepository();
  const cloudinary = new MockCloudinaryService();
  const base = generationService(opts.templates ?? []);
  const node = createGenerationNode({
    generation: base,
    generatedRepo,
    ideaRepo,
    researchRepo: new FakeTrendResearchRepository(),
    cloudinary,
    maxMemesPerCycle: opts.maxMemes ?? 3,
    logger: silentLogger,
  });
  return { node, ideaRepo, generatedRepo, cloudinary };
}

async function seedIdea(repo: FakeMemeIdeaRepository, idea: MemeIdeaRecord): Promise<void> {
  await repo.upsertByDedupeKey({
    sourceTrendId: idea.sourceTrendId,
    researchId: idea.researchId,
    jobId: idea.jobId,
    title: idea.title,
    caption: idea.caption,
    setup: idea.setup,
    punchline: idea.punchline,
    format: idea.format,
    targetAudience: idea.targetAudience,
    language: idea.language,
    humorStyle: idea.humorStyle,
    contextSummary: idea.contextSummary,
    confidence: idea.confidence,
    status: idea.status,
    qualityScores: idea.qualityScores,
    rejectionReasons: idea.rejectionReasons,
    dedupeKey: idea.dedupeKey,
    provider: idea.provider,
    model: idea.model,
  });
  // Keep the original id: the fake generates its own uuid on insert.
  const stored = repo.rows.find((r) => r.dedupeKey === idea.dedupeKey);
  if (stored) stored.id = idea.id;
}

function nodeState(candidateId: string) {
  return {
    jobId: 'job-gen-1',
    trigger: 'MANUAL',
    queue: [{ id: candidateId, category: 'Cricket', name: 'Test trend' }],
  } as unknown as Parameters<ReturnType<typeof createGenerationNode>>[0];
}

describe('generation node', () => {
  it('converts an ACCEPTED idea into a PENDING_REVIEW GeneratedMeme + upload', async () => {
    const { node, ideaRepo, generatedRepo, cloudinary } = nodeHarness();
    const idea = makeIdea();
    await seedIdea(ideaRepo, idea);

    const result = await node(nodeState(idea.sourceTrendId));
    expect(result.generated).toBe(1);
    expect(result.imageCalls).toBe(1);
    expect(generatedRepo.rows).toHaveLength(1);
    const row = generatedRepo.rows[0]!;
    expect(row.ideaId).toBe(idea.id);
    expect(row.status).toBe('PENDING_REVIEW');
    expect(row.method).toBe('C_TYPOGRAPHY');
    expect(row.rightsStatus).toBe('ORIGINAL');
    expect(row.imageUrl).toContain('res.cloudinary.com');
    expect(row.imagePublicId).toBeTruthy();
    expect(row.width).toBe(1200);
    expect(row.qualityScores.dimensionsOk).toBe(true);
    expect(row.generationProvider).toBe('sharp');
    expect(cloudinary.uploads).toHaveLength(1);
    expect(cloudinary.uploads[0]?.folder).toBe('memelab/ai-memes');
  });

  it('never generates images for REJECTED ideas', async () => {
    const { node, ideaRepo, generatedRepo, cloudinary } = nodeHarness();
    const rejected = makeIdea({ status: 'REJECTED', rejectionReasons: ['LANGUAGE_MISMATCH'] });
    await seedIdea(ideaRepo, rejected);

    const result = await node(nodeState(rejected.sourceTrendId));
    expect(result.generated).toBe(0);
    expect(result.imageCalls).toBe(0);
    expect(generatedRepo.rows).toEqual([]);
    expect(cloudinary.uploads).toEqual([]);
  });

  it('is idempotent on rerun: skips PENDING_REVIEW memes, no second upload', async () => {
    const { node, ideaRepo, generatedRepo, cloudinary } = nodeHarness();
    const idea = makeIdea();
    await seedIdea(ideaRepo, idea);

    await node(nodeState(idea.sourceTrendId));
    const second = await node(nodeState(idea.sourceTrendId));
    expect(second.generated).toBe(0);
    expect(second.imageCalls).toBe(0);
    expect(generatedRepo.rows).toHaveLength(1);
    expect(generatedRepo.rows[0]!.status).toBe('PENDING_REVIEW');
    expect(cloudinary.uploads).toHaveLength(1);
  });

  it('persists FAILED with UPLOAD_FAILED and uploads nothing when Cloudinary fails', async () => {
    const { node, ideaRepo, generatedRepo, cloudinary } = nodeHarness();
    const idea = makeIdea();
    await seedIdea(ideaRepo, idea);
    cloudinary.failUpload = true;

    const result = await node(nodeState(idea.sourceTrendId));
    expect(result.generated).toBe(0);
    const row = generatedRepo.rows[0]!;
    expect(row.status).toBe('FAILED');
    expect(row.rejectionReasons).toEqual(['UPLOAD_FAILED']);
    expect(row.imageUrl).toBeNull();
    expect(cloudinary.uploads).toEqual([]);
  });

  it('deletes the just-uploaded asset when persistence fails after upload (no orphans)', async () => {
    const { node, ideaRepo, generatedRepo, cloudinary } = nodeHarness();
    const idea = makeIdea();
    await seedIdea(ideaRepo, idea);
    generatedRepo.failOnIdeaId = idea.id;

    const result = await node(nodeState(idea.sourceTrendId));
    expect(result.generated).toBe(0);
    expect(cloudinary.uploads).toHaveLength(1);
    expect(cloudinary.deleteCalls).toEqual([cloudinary.uploads[0]!.publicId]);
    expect(generatedRepo.rows).toEqual([]);
  });

  it('retries a FAILED generation into the same row and uploads once it succeeds', async () => {
    const { node, ideaRepo, generatedRepo, cloudinary } = nodeHarness();
    const idea = makeIdea();
    await seedIdea(ideaRepo, idea);
    cloudinary.failUpload = true;
    await node(nodeState(idea.sourceTrendId));
    expect(generatedRepo.rows[0]!.status).toBe('FAILED');

    cloudinary.failUpload = false;
    const retry = await node(nodeState(idea.sourceTrendId));
    expect(retry.generated).toBe(1);
    expect(generatedRepo.rows).toHaveLength(1);
    expect(generatedRepo.rows[0]!.status).toBe('PENDING_REVIEW');
    expect(generatedRepo.rows[0]!.imagePublicId).toBeTruthy();
    expect(cloudinary.uploads).toHaveLength(1);
  });

  it('blocks a byte-identical duplicate asset from another idea (DUPLICATE_ASSET)', async () => {
    const { node, ideaRepo, generatedRepo, cloudinary } = nodeHarness();
    const idea = makeIdea();
    await seedIdea(ideaRepo, idea);

    // Reproduce the exact buffer the node will render for this idea.
    const expected = await generationService().generate({ idea });
    expect(expected.ok).toBe(true);
    if (!expected.ok) return;
    const hash = imageHashOf(expected.render.buffer);

    await generatedRepo.upsertByIdeaId({
      ideaId: randomUUID(),
      researchId: RESEARCH_ID,
      sourceTrendId: CANDIDATE_ID,
      method: 'C_TYPOGRAPHY',
      rightsStatus: 'ORIGINAL',
      imageUrl: 'https://res.cloudinary.com/test/image/upload/existing.jpg',
      imagePublicId: 'memelab/ai-memes/existing',
      imageHash: hash,
      status: 'PENDING_REVIEW',
      qualityScores: {},
      rejectionReasons: [],
    });

    const result = await node(nodeState(idea.sourceTrendId));
    expect(result.generated).toBe(0);
    expect(cloudinary.uploads).toEqual([]);
    const row = generatedRepo.rows.find((r) => r.ideaId === idea.id);
    expect(row?.status).toBe('FAILED');
    expect(row?.rejectionReasons).toEqual(['DUPLICATE_ASSET']);
  });

  it('honours maxMemesPerCycle', async () => {
    const { node, ideaRepo, generatedRepo } = nodeHarness({ maxMemes: 1 });
    await seedIdea(ideaRepo, makeIdea());
    await seedIdea(ideaRepo, makeIdea());

    const result = await node(nodeState(CANDIDATE_ID));
    expect(result.generated).toBe(1);
    expect(generatedRepo.rows).toHaveLength(1);
  });
});

/* -------------------------------- admin API -------------------------------- */

describe('generated memes admin API', () => {
  async function seedGenerated(ctx: ReturnType<typeof buildTestApp>, status: string) {
    const ideaId = randomUUID();
    await ctx.memeIdeas.upsertByDedupeKey({
      sourceTrendId: CANDIDATE_ID,
      researchId: RESEARCH_ID,
      title: 'Seeded Idea',
      caption: 'seed caption',
      setup: 's',
      punchline: 'p',
      format: 'POV',
      targetAudience: 'Students',
      language: 'hinglish',
      humorStyle: 'relatable',
      contextSummary: 'ctx',
      confidence: 0.8,
      status: 'ACCEPTED',
      qualityScores: { relevance: 0.8, originality: 0.9, humor: 0.8, clarity: 1, culturalSuitability: 1, overall: 0.8 },
      dedupeKey: `seed-${randomUUID()}`,
      provider: 'mock',
      model: 'mock-1',
    });
    const storedIdea = ctx.memeIdeas.rows[ctx.memeIdeas.rows.length - 1]!;
    storedIdea.id = ideaId;
    return ctx.generatedMemes.upsertByIdeaId({
      ideaId,
      researchId: RESEARCH_ID,
      sourceTrendId: CANDIDATE_ID,
      method: 'C_TYPOGRAPHY',
      rightsStatus: 'ORIGINAL',
      rightsBasis: 'original-programmatic-render',
      imageUrl: status === 'FAILED' ? null : 'https://res.cloudinary.com/test/image/upload/meme.jpg',
      imagePublicId: status === 'FAILED' ? null : 'memelab/ai-memes/meme',
      width: 1200,
      height: 1200,
      format: 'png',
      status,
      qualityScores: { dimensionsOk: true },
      rejectionReasons: status === 'FAILED' ? ['UPLOAD_FAILED'] : [],
    });
  }

  it('lists, details (with idea), approves and rejects with reviewer audit', async () => {
    const ctx = buildTestApp({ adminEmails: ['admin@example.com'] });
    const admin = await registerUser(ctx, { email: 'admin@example.com' });
    const meme = await seedGenerated(ctx, 'PENDING_REVIEW');

    const list = await admin.agent.get('/api/v1/admin/ai-memes/generated?limit=5');
    expect(list.status).toBe(200);
    expect(list.body.data.memes).toHaveLength(1);
    expect(list.body.data.memes[0].status).toBe('PENDING_REVIEW');

    const detail = await admin.agent.get(`/api/v1/admin/ai-memes/generated/${meme.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.meme.id).toBe(meme.id);
    expect(detail.body.data.idea.title).toBe('Seeded Idea');
    expect(detail.body.data.idea.caption).toBe('seed caption');

    const approved = await admin.agent
      .post(`/api/v1/admin/ai-memes/generated/${meme.id}/approve`)
      .send({});
    expect(approved.status).toBe(200);
    expect(approved.body.data.meme.status).toBe('APPROVED');
    expect(approved.body.data.meme.reviewedBy).toBeTruthy();
    expect(approved.body.data.meme.reviewedAt).toBeTruthy();
    const reviewedAt = approved.body.data.meme.reviewedAt;

    // Idempotent re-approval returns the meme unchanged.
    const again = await admin.agent.post(`/api/v1/admin/ai-memes/generated/${meme.id}/approve`).send({});
    expect(again.status).toBe(200);
    expect(again.body.data.meme.status).toBe('APPROVED');
    expect(again.body.data.meme.reviewedAt).toBe(reviewedAt);

    const rejected = await admin.agent
      .post(`/api/v1/admin/ai-memes/generated/${meme.id}/reject`)
      .send({ reason: 'Text clipped on review' });
    expect(rejected.status).toBe(200);
    expect(rejected.body.data.meme.status).toBe('REJECTED');
    expect(rejected.body.data.meme.reviewReason).toBe('Text clipped on review');

    // A rejected meme cannot be approved afterwards.
    const revive = await admin.agent.post(`/api/v1/admin/ai-memes/generated/${meme.id}/approve`).send({});
    expect(revive.status).toBe(409);
  });

  it('refuses to approve a FAILED meme and filters by status', async () => {
    const ctx = buildTestApp({ adminEmails: ['admin@example.com'] });
    const admin = await registerUser(ctx, { email: 'admin@example.com' });
    const failed = await seedGenerated(ctx, 'FAILED');

    const approve = await admin.agent.post(`/api/v1/admin/ai-memes/generated/${failed.id}/approve`).send({});
    expect(approve.status).toBe(409);

    const filtered = await admin.agent.get('/api/v1/admin/ai-memes/generated?status=FAILED');
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.memes).toHaveLength(1);
    expect(filtered.body.data.memes[0].id).toBe(failed.id);

    const missing = await admin.agent.get(`/api/v1/admin/ai-memes/generated/${randomUUID()}`);
    expect(missing.status).toBe(404);
  });

  it('rejects unauthenticated and non-admin requests', async () => {
    const ctx = buildTestApp({ adminEmails: ['admin@example.com'] });
    const nonAdmin = await registerUser(ctx);
    const meme = await seedGenerated(ctx, 'PENDING_REVIEW');

    const anon = await request(ctx.app).get('/api/v1/admin/ai-memes/generated');
    expect(anon.status).toBe(401);

    const forbidden = await nonAdmin.agent.get('/api/v1/admin/ai-memes/generated');
    expect(forbidden.status).toBe(403);

    const forbiddenApprove = await nonAdmin.agent
      .post(`/api/v1/admin/ai-memes/generated/${meme.id}/approve`)
      .send({});
    expect(forbiddenApprove.status).toBe(403);
  });
});

/* ------------------------- graph checkpoint recovery ------------------------ */

describe('generation in the full graph + checkpoint recovery', () => {
  const SUMMARY: DiscoverySummary = {
    startedAt: '2026-12-18T00:00:00.000Z',
    finishedAt: '2026-12-18T00:00:01.000Z',
    expired: 0,
    sources: [{ source: 'GOOGLE_TRENDS', configured: true, ok: true, fetched: 1, created: 1, updated: 0 }],
  };

  function graphDeps(shared: {
    researchRepo: FakeTrendResearchRepository;
    ideaRepo: FakeMemeIdeaRepository;
    generatedRepo: FakeGeneratedMemeRepository;
    cloudinary: MockCloudinaryService;
  }): AiMemeGraphDepsFull {
    const llm = new MockLlmProvider();
    const search = new MockWebSearchClient();
    return {
      runDiscovery: async () => SUMMARY,
      listQueueCandidates: async () => [
        {
          id: 'c1', name: 'Pushpa 2 Trailer!', category: 'Bollywood', region: 'IN',
          source: 'GOOGLE_TRENDS', trendScore: 90, status: 'AWAITING_REVIEW',
          description: 'Trailer buzz', confidence: 0.7, sourceUrl: null,
        },
      ],
      maxTrendsPerCycle: 5,
      research: new TrendResearchService({
        search,
        extract: new MockWebExtractClient(),
        news: new NewsSearch(search),
        llm,
        logger: silentLogger,
      }),
      researchRepo: shared.researchRepo,
      searchBudgetPerRun: 25,
      opportunityThreshold: 50,
      ideation: new MemeIdeationService({ llm, logger: silentLogger }),
      ideaRepo: shared.ideaRepo,
      conceptsPerTrend: 3,
      ideaQualityThreshold: 0.55,
      generation: generationService(),
      generatedRepo: shared.generatedRepo,
      cloudinary: shared.cloudinary,
      maxMemesPerCycle: 3,
      logger: silentLogger,
    };
  }

  it('pauses before generation and resumes to produce PENDING_REVIEW memes exactly once', async () => {
    const shared = {
      researchRepo: new FakeTrendResearchRepository(),
      ideaRepo: new FakeMemeIdeaRepository(),
      generatedRepo: new FakeGeneratedMemeRepository(),
      cloudinary: new MockCloudinaryService(),
    };
    const saver = new MemorySaver();
    const config = { configurable: { thread_id: 'job-gen-checkpoint' } };

    const first = buildAiMemeGraph(graphDeps(shared), { checkpointer: saver, interruptBefore: ['generation'] });
    await first.invoke({ jobId: 'job-gen-checkpoint', trigger: 'MANUAL' }, config);
    const snapshot = await first.getState(config);
    expect(snapshot.next).toContain('generation');
    expect(shared.generatedRepo.rows).toEqual([]);
    expect(shared.cloudinary.uploads).toEqual([]);
    const accepted = shared.ideaRepo.rows.filter((r) => r.status === 'ACCEPTED');
    expect(accepted.length).toBeGreaterThanOrEqual(1);

    // Fresh compiled graph over the same saver + repos resumes the thread.
    const second = buildAiMemeGraph(graphDeps(shared), { checkpointer: saver });
    const final = await second.invoke(null, config);
    expect(final.generated).toBe(accepted.length);
    expect(shared.generatedRepo.rows).toHaveLength(accepted.length);
    for (const row of shared.generatedRepo.rows) {
      expect(row.status).toBe('PENDING_REVIEW');
      expect(row.method).toBe('C_TYPOGRAPHY');
      expect(row.imagePublicId).toBeTruthy();
    }
    expect(shared.cloudinary.uploads).toHaveLength(accepted.length);

    // A second full run over the same repos is a no-op (idempotent).
    const third = buildAiMemeGraph(graphDeps(shared), { checkpointer: new MemorySaver() });
    const rerun = await third.invoke(
      { jobId: 'job-gen-rerun', trigger: 'MANUAL' },
      { configurable: { thread_id: 'job-gen-rerun' } },
    );
    expect(rerun.generated).toBe(0);
    expect(shared.generatedRepo.rows).toHaveLength(accepted.length);
    expect(shared.cloudinary.uploads).toHaveLength(accepted.length);
  });
});
