import multer from 'multer';
import type { AppConfig } from '../config/env';
import { ValidationError } from '../utils/errors';

const ALLOWED_MIMETYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * In-memory upload (bytes never touch Render's ephemeral disk).
 * The MIME check here is only a first hint — the post service
 * re-validates the real image signature with Sharp before storage.
 */
export function createImageUpload(config: AppConfig) {
  return multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.maxImageSizeMb * 1024 * 1024,
      files: 1,
      fieldSize: 16 * 1024,
    },
    fileFilter: (_req, file, callback) => {
      if (ALLOWED_MIMETYPES.has(file.mimetype)) {
        callback(null, true);
        return;
      }
      callback(
        new ValidationError('Only JPEG, PNG and WebP images are allowed', [
          { field: 'image', message: 'Only JPEG, PNG and WebP images are allowed' },
        ]),
      );
    },
  });
}
