import type { Logger } from 'pino';
import type {
  GeneratedMemeRepository,
  MemeIdeaRepository,
  TrendResearchRepository,
  UpsertGeneratedMemeData,
} from '../../../../types/domain';
import type { CloudinaryService } from '../../../../services/cloudinary.service';
import {
  imageHashOf,
  type GenerationOutcome,
  type MemeGenerationService,
} from '../../services/generation.service';
import type { MemeGraphStateValue } from '../meme-state';

export interface GenerationNodeDeps {
  generation: MemeGenerationService;
  generatedRepo: GeneratedMemeRepository;
  ideaRepo: MemeIdeaRepository;
  researchRepo: TrendResearchRepository;
  cloudinary: CloudinaryService;
  maxMemesPerCycle: number;
  logger: Logger;
}

const UPLOAD_FOLDER = 'memelab/ai-memes';

/**
 * Generation node (Phase 4): converts ACCEPTED ideas into validated images
 * (Method A rights-cleared templates, Method C typography), uploads to
 * Cloudinary, and persists GeneratedMeme rows in PENDING_REVIEW. Rejected
 * ideas never reach this node (only ACCEPTED are loaded). Every generated
 * meme requires admin approval later — this node never publishes.
 *
 * Failure handling per idea: validation/rights failures persist a FAILED row
 * with reasons and upload nothing; upload failures persist FAILED with
 * UPLOAD_FAILED; persistence failures after a successful upload delete the
 * just-uploaded asset (compensating cleanup). Re-runs skip ideas that already
 * have a PENDING_REVIEW/APPROVED meme, and upsert by ideaId otherwise, so
 * duplicate execution cannot create duplicate rows or assets.
 */
export function createGenerationNode(deps: GenerationNodeDeps) {
  return async (state: MemeGraphStateValue) => {
    let generated = 0;
    let imageCalls = 0;
    const errors: string[] = [];

    const persistFailure = async (
      data: Omit<UpsertGeneratedMemeData, 'status' | 'rejectionReasons' | 'qualityScores'>,
      reasons: string[],
      qualityScores: UpsertGeneratedMemeData['qualityScores'],
    ): Promise<void> => {
      try {
        await deps.generatedRepo.upsertByIdeaId({
          ...data,
          status: 'FAILED',
          qualityScores,
          rejectionReasons: reasons,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'generated meme persistence failed';
        errors.push(`generation-persist:${data.ideaId}:${message}`.slice(0, 300));
        deps.logger.warn({ err, ideaId: data.ideaId }, 'AI meme generation failure-row persistence failed');
      }
    };

    outer: for (const candidate of state.queue) {
      let acceptedIdeas: Awaited<ReturnType<MemeIdeaRepository['findAcceptedByCandidateId']>>;
      try {
        acceptedIdeas = await deps.ideaRepo.findAcceptedByCandidateId(candidate.id);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'idea lookup failed';
        errors.push(`generation:${candidate.id}:${message}`.slice(0, 300));
        deps.logger.warn({ err, candidateId: candidate.id }, 'AI meme generation: accepted-idea lookup failed');
        continue;
      }
      if (acceptedIdeas.length === 0) continue;

      const research = await deps.researchRepo.findByCandidateId(candidate.id).catch(() => null);
      const researchCategory = research?.category ?? candidate.category;

      for (const idea of acceptedIdeas) {
        if (generated >= deps.maxMemesPerCycle) break outer;

        const existing = await deps.generatedRepo.findByIdeaId(idea.id).catch(() => null);
        if (
          existing &&
          (existing.status === 'PENDING_REVIEW' ||
            existing.status === 'APPROVED' ||
            existing.status === 'PUBLISHING' ||
            existing.status === 'PUBLISHED')
        ) {
          continue; // already generated (or live as a post); idempotent skip
        }

        imageCalls += 1;
        let outcome: GenerationOutcome;
        try {
          outcome = await deps.generation.generate({
            idea,
            candidateCategory: candidate.category,
            researchCategory,
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : 'image generation failed';
          errors.push(`generation:${idea.id}:${message}`.slice(0, 300));
          deps.logger.warn({ err, ideaId: idea.id }, 'AI meme image generation failed');
          await persistFailure(
            {
              ideaId: idea.id,
              researchId: idea.researchId,
              sourceTrendId: idea.sourceTrendId,
              jobId: state.jobId || null,
              method: 'C_TYPOGRAPHY',
              rightsStatus: 'UNKNOWN',
              generationProvider: deps.generation.generationProvider,
              generationModel: deps.generation.generationModel,
            },
            ['RENDER_FAILED'],
            {},
          );
          continue;
        }

        if (!outcome.ok) {
          deps.logger.info(
            { jobId: state.jobId, ideaId: idea.id, reasons: outcome.reasons, method: outcome.method },
            'AI meme image validation failed; persisting FAILED row without upload',
          );
          await persistFailure(
            {
              ideaId: idea.id,
              researchId: idea.researchId,
              sourceTrendId: idea.sourceTrendId,
              jobId: state.jobId || null,
              method: outcome.method,
              templateId: outcome.template?.id ?? null,
              templateSource: outcome.template?.source ?? null,
              templateSourceUrl: outcome.template?.sourceUrl ?? null,
              attribution: outcome.template?.attribution ?? null,
              rightsStatus: outcome.rightsStatus,
              rightsBasis: outcome.rightsBasis,
              generationProvider: deps.generation.generationProvider,
              generationModel: deps.generation.generationModel,
            },
            outcome.reasons,
            outcome.qualityScores,
          );
          continue;
        }

        const { render } = outcome;
        const imageHash = imageHashOf(render.buffer);

        const duplicate = await deps.generatedRepo.findByImageHash(imageHash).catch(() => null);
        // Only an existing uploaded asset blocks: a FAILED row from another
        // idea (upload never happened) must not block this idea forever.
        if (duplicate && duplicate.ideaId !== idea.id && duplicate.imagePublicId) {
          await persistFailure(
            {
              ideaId: idea.id,
              researchId: idea.researchId,
              sourceTrendId: idea.sourceTrendId,
              jobId: state.jobId || null,
              method: render.method,
              templateId: render.template?.id ?? null,
              templateSource: render.template?.source ?? null,
              templateSourceUrl: render.template?.sourceUrl ?? null,
              attribution: render.template?.attribution ?? null,
              rightsStatus: render.rightsStatus,
              rightsBasis: render.rightsBasis,
              width: render.width,
              height: render.height,
              format: render.format,
              imageHash,
              generationProvider: deps.generation.generationProvider,
              generationModel: deps.generation.generationModel,
            },
            ['DUPLICATE_ASSET'],
            outcome.qualityScores,
          );
          continue;
        }

        let uploaded: Awaited<ReturnType<CloudinaryService['upload']>>;
        try {
          uploaded = await deps.cloudinary.upload(render.buffer, UPLOAD_FOLDER);
        } catch (err) {
          const message = err instanceof Error ? err.message : 'upload failed';
          errors.push(`generation-upload:${idea.id}:${message}`.slice(0, 300));
          deps.logger.warn({ err, ideaId: idea.id }, 'AI meme image upload failed');
          await persistFailure(
            {
              ideaId: idea.id,
              researchId: idea.researchId,
              sourceTrendId: idea.sourceTrendId,
              jobId: state.jobId || null,
              method: render.method,
              templateId: render.template?.id ?? null,
              templateSource: render.template?.source ?? null,
              templateSourceUrl: render.template?.sourceUrl ?? null,
              attribution: render.template?.attribution ?? null,
              rightsStatus: render.rightsStatus,
              rightsBasis: render.rightsBasis,
              width: render.width,
              height: render.height,
              format: render.format,
              imageHash,
              generationProvider: deps.generation.generationProvider,
              generationModel: deps.generation.generationModel,
            },
            ['UPLOAD_FAILED'],
            outcome.qualityScores,
          );
          continue;
        }

        try {
          await deps.generatedRepo.upsertByIdeaId({
            ideaId: idea.id,
            researchId: idea.researchId,
            sourceTrendId: idea.sourceTrendId,
            jobId: state.jobId || null,
            method: render.method,
            templateId: render.template?.id ?? null,
            templateSource: render.template?.source ?? null,
            templateSourceUrl: render.template?.sourceUrl ?? null,
            attribution: render.template?.attribution ?? null,
            rightsStatus: render.rightsStatus,
            rightsBasis: render.rightsBasis,
            imageUrl: uploaded.url,
            imagePublicId: uploaded.publicId,
            width: render.width,
            height: render.height,
            format: render.format,
            imageHash,
            generationProvider: deps.generation.generationProvider,
            generationModel: deps.generation.generationModel,
            status: 'PENDING_REVIEW',
            qualityScores: outcome.qualityScores,
            rejectionReasons: [],
          });
        } catch (err) {
          // Compensating cleanup: a successful upload with no DB row must
          // not leak an orphaned Cloudinary asset.
          await deps.cloudinary.delete(uploaded.publicId).catch(() => undefined);
          const message = err instanceof Error ? err.message : 'generated meme persistence failed';
          errors.push(`generation-persist:${idea.id}:${message}`.slice(0, 300));
          deps.logger.warn({ err, ideaId: idea.id }, 'AI meme generated-row persistence failed after upload; asset deleted');
          continue;
        }

        // Replaced a previous (failed/rejected) attempt's asset: clean it up
        // only after the new row is safely persisted.
        if (existing?.imagePublicId && existing.imagePublicId !== uploaded.publicId) {
          await deps.cloudinary.delete(existing.imagePublicId).catch(() => undefined);
        }

        generated += 1;
        deps.logger.info(
          { jobId: state.jobId, ideaId: idea.id, method: render.method, publicId: uploaded.publicId },
          'AI meme image generated and persisted for review',
        );
      }
    }

    return { generated, imageCalls, errors };
  };
}
