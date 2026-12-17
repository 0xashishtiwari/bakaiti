import { z } from 'zod';
import { postIdParamsSchema } from '../posts/posts.schema';
import { cursorPaginationQuerySchema } from '../posts/posts.schema';

export { postIdParamsSchema, cursorPaginationQuerySchema };

export const createCommentSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, 'Comment must not be empty')
    .max(500, 'Comment must be at most 500 characters'),
});

export const commentIdParamsSchema = z.object({
  commentId: z.uuid('Invalid comment id'),
});

export type CreateCommentInput = z.infer<typeof createCommentSchema>;
