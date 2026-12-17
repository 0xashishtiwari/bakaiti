import { v2 as cloudinary } from 'cloudinary';
import type { AppConfig } from './env';

/** Configure the Cloudinary SDK once from validated environment config. */
export function configureCloudinary(config: AppConfig): typeof cloudinary {
  cloudinary.config({
    cloud_name: config.cloudinary.cloudName || undefined,
    api_key: config.cloudinary.apiKey || undefined,
    api_secret: config.cloudinary.apiSecret || undefined,
    secure: true,
  });
  return cloudinary;
}
