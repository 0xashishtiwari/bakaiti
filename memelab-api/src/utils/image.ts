import sharp from 'sharp';
import { ValidationError } from './errors';

export type SupportedImageFormat = 'jpeg' | 'png' | 'webp';

export interface ProcessedImage {
  buffer: Buffer;
  format: SupportedImageFormat;
  width: number;
  height: number;
}

const MAX_DIMENSION = 8000;

/** Detect the real format from magic bytes — never trust MIME alone. */
export function detectImageFormat(buffer: Buffer): SupportedImageFormat | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

/**
 * Validate an uploaded image by signature + decoded metadata, then
 * re-encode it with Sharp (strips metadata, applies EXIF rotation and
 * guarantees the stored bytes match the declared format).
 */
export async function validateAndProcessImage(buffer: Buffer): Promise<ProcessedImage> {
  const detected = detectImageFormat(buffer);
  if (!detected) {
    throw new ValidationError('Only JPEG, PNG and WebP images are allowed', [
      { field: 'image', message: 'Only JPEG, PNG and WebP images are allowed' },
    ]);
  }

  let metadata: sharp.Metadata;
  try {
    metadata = await sharp(buffer).metadata();
  } catch {
    throw new ValidationError('Uploaded file is not a valid image', [
      { field: 'image', message: 'Uploaded file is not a valid image' },
    ]);
  }

  if (!metadata.format || metadata.format !== detected) {
    throw new ValidationError('Image content does not match its declared format', [
      { field: 'image', message: 'Image content does not match its declared format' },
    ]);
  }
  if (
    (metadata.width !== undefined && metadata.width > MAX_DIMENSION) ||
    (metadata.height !== undefined && metadata.height > MAX_DIMENSION)
  ) {
    throw new ValidationError('Image dimensions are too large', [
      { field: 'image', message: `Image dimensions must not exceed ${MAX_DIMENSION}px` },
    ]);
  }

  const pipeline = sharp(buffer).rotate();
  const encoded =
    detected === 'jpeg'
      ? await pipeline.jpeg({ quality: 85 }).toBuffer({ resolveWithObject: true })
      : detected === 'png'
        ? await pipeline.png().toBuffer({ resolveWithObject: true })
        : await pipeline.webp({ quality: 85 }).toBuffer({ resolveWithObject: true });

  return {
    buffer: encoded.data,
    format: detected,
    width: encoded.info.width,
    height: encoded.info.height,
  };
}
