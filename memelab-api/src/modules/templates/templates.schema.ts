import { z } from 'zod';
import { DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT } from '../../utils/pagination';

export const listTemplatesQuerySchema = z.object({
  search: z.string().trim().min(1).max(100).optional(),
  category: z.string().trim().min(1).max(80).optional(),
  section: z.enum(['trending', 'new', 'india', 'global', 'classic']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_LIMIT).default(DEFAULT_PAGE_LIMIT),
});

export const templateIdParamsSchema = z.object({
  templateId: z.uuid('Invalid template id'),
});

export type ListTemplatesInput = z.infer<typeof listTemplatesQuerySchema>;
