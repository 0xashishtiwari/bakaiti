import { z } from 'zod';
import { usernameSchema } from '../auth/auth.schema';

export const usernameParamsSchema = z.object({
  username: usernameSchema,
});

export const updateMeSchema = z
  .object({
    username: usernameSchema.optional(),
    displayName: z.string().trim().min(1, 'Display name is required').max(50).optional(),
    bio: z
      .string()
      .trim()
      .max(160, 'Bio must be at most 160 characters')
      .nullable()
      .optional(),
    avatarUrl: z
      .string()
      .url('Avatar URL must be a valid URL')
      .max(500)
      .nullable()
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });

export type UpdateMeInput = z.infer<typeof updateMeSchema>;
