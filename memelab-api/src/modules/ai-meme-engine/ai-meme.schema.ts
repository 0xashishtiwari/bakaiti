import { z } from 'zod';

export const listJobsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const jobIdParamsSchema = z.object({
  id: z.string().uuid(),
});

export type ListJobsInput = z.infer<typeof listJobsQuerySchema>;
export type JobIdInput = z.infer<typeof jobIdParamsSchema>;

export const listIdeasQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  status: z.enum(['ACCEPTED', 'REJECTED']).optional(),
});

export const ideaIdParamsSchema = z.object({
  id: z.string().uuid(),
});

export type ListIdeasInput = z.infer<typeof listIdeasQuerySchema>;
export type IdeaIdInput = z.infer<typeof ideaIdParamsSchema>;

export const listGeneratedQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  status: z.enum(['PENDING_REVIEW', 'APPROVED', 'REJECTED', 'FAILED', 'PUBLISHING', 'PUBLISHED']).optional(),
});

export const generatedIdParamsSchema = z.object({
  id: z.string().uuid(),
});

export const reviewGeneratedBodySchema = z.object({
  reason: z.string().max(500).optional(),
});

export const noteGeneratedBodySchema = z.object({
  note: z.string().trim().min(1).max(500),
});

export type ListGeneratedInput = z.infer<typeof listGeneratedQuerySchema>;
export type NoteGeneratedInput = z.infer<typeof noteGeneratedBodySchema>;
export type GeneratedIdInput = z.infer<typeof generatedIdParamsSchema>;
export type ReviewGeneratedInput = z.infer<typeof reviewGeneratedBodySchema>;
