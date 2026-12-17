import { z } from 'zod';
import { DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT } from '../../utils/pagination';

export const postIdParamsSchema = z.object({
  postId: z.uuid('Invalid post id'),
});

export const cursorPaginationQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_LIMIT)
    .default(DEFAULT_PAGE_LIMIT),
  cursor: z.string().min(1).max(512).optional(),
});

const optionalBooleanFromMultipart = z
  .union([z.boolean(), z.literal('true'), z.literal('false'), z.literal('1'), z.literal('0')])
  .transform((v) => v === true || v === 'true' || v === '1');

export const createPostSchema = z.object({
  type: z.enum(['MEME', 'TEXT'], { message: 'Type must be MEME or TEXT' }),
  content: z.string().trim().max(2000, 'Content must be at most 2000 characters').optional(),
});

export const updatePostSchema = z.object({
  type: z.enum(['MEME', 'TEXT']).optional(),
  content: z.string().trim().max(2000, 'Content must be at most 2000 characters').optional(),
  removeImage: optionalBooleanFromMultipart.optional(),
});

export type CreatePostInput = z.infer<typeof createPostSchema>;
export type UpdatePostInput = z.infer<typeof updatePostSchema>;
export type CursorInput = z.infer<typeof cursorPaginationQuerySchema>;
