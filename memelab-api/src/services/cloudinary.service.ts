import type { UploadApiResponse } from 'cloudinary';
import type { Logger } from 'pino';
import { configureCloudinary } from '../config/cloudinary';
import type { AppConfig } from '../config/env';
import { AppError } from '../utils/errors';

export interface UploadedImage {
  url: string;
  publicId: string;
}

/** Storage contract used by services — mocked in tests. */
export interface CloudinaryService {
  upload(buffer: Buffer, folder?: string): Promise<UploadedImage>;
  delete(publicId: string): Promise<void>;
}

interface UploaderLike {
  upload_stream(
    options: Record<string, unknown>,
    callback: (error: unknown, result?: UploadApiResponse) => void,
  ): { end: (chunk: Buffer) => void };
  destroy(
    publicId: string,
    options?: Record<string, unknown>,
  ): Promise<{ result?: string }>;
}

export class CloudinaryStorageService implements CloudinaryService {
  private readonly uploader: UploaderLike;
  private readonly folder: string;
  private readonly logger: Logger;

  constructor(config: AppConfig, logger: Logger) {
    const cloudinary = configureCloudinary(config);
    this.uploader = cloudinary.uploader as unknown as UploaderLike;
    this.folder = config.cloudinary.folder;
    this.logger = logger;
  }

  upload(buffer: Buffer, folder?: string): Promise<UploadedImage> {
    return new Promise<UploadedImage>((resolve, reject) => {
      const fail = (err: unknown) => {
        this.logger.error({ err }, 'Cloudinary upload failed');
        reject(new AppError(502, 'Image upload failed. Please try again.'));
      };
      try {
        const stream = this.uploader.upload_stream(
          {
            folder: folder ?? this.folder,
            resource_type: 'image',
            transformation: [{ quality: 'auto' }],
          },
          (error, result) => {
            if (error || !result) {
              fail(error ?? new Error('Empty Cloudinary response'));
              return;
            }
            resolve({ url: result.secure_url, publicId: result.public_id });
          },
        );
        stream.end(buffer);
      } catch (err) {
        // SDK can throw synchronously (e.g. missing credentials).
        fail(err);
      }
    });
  }

  async delete(publicId: string): Promise<void> {
    try {
      const result = await this.uploader.destroy(publicId, { resource_type: 'image' });
      if (result.result !== 'ok' && result.result !== 'not found') {
        this.logger.warn({ publicId, result: result.result }, 'Cloudinary delete returned unexpected result');
      }
    } catch (err) {
      // Best-effort cleanup: log and continue, the DB row is source of truth.
      this.logger.warn({ err, publicId }, 'Cloudinary delete failed');
    }
  }
}
