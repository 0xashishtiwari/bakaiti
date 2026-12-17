import { z } from 'zod';
import { DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT } from '../../utils/pagination';
import { TREND_STATUSES } from './trends.types';

export const listCandidatesQuerySchema = z.object({
  status: z.enum(TREND_STATUSES).optional(),
  category: z.string().trim().min(1).max(80).optional(),
  region: z.enum(['IN', 'GLOBAL']).optional(),
  search: z.string().trim().min(1).max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_LIMIT).default(DEFAULT_PAGE_LIMIT),
});

export const listTopicsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export const trendIdParamsSchema = z.object({
  trendId: z.uuid('Invalid trend id'),
});

export const approveTrendBodySchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  category: z.string().trim().min(1).max(80).optional(),
  region: z.enum(['IN', 'GLOBAL']).optional(),
  imageUrl: z.string().trim().url('imageUrl must be a valid URL').max(500).optional(),
});

export type ListCandidatesInput = z.infer<typeof listCandidatesQuerySchema>;
export type ApproveTrendInput = z.infer<typeof approveTrendBodySchema>;
