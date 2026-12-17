import { PrismaClient } from '@prisma/client';

/**
 * Meme template seeding.
 *
 * MemeLab does not invent or hot-link third-party image URLs. Supply
 * templates you own (e.g. uploaded to your Cloudinary account) through
 * the TEMPLATE_SEED_DATA environment variable: a JSON array of
 *   { "name": string, "imageUrl": string, "category": string,
 *     "imagePublicId"?: string }
 *
 * Example:
 *   TEMPLATE_SEED_DATA='[{"name":"Drake","imageUrl":"https://res.cloudinary.com/<cloud>/image/upload/.../drake.jpg","category":"classic","imagePublicId":"memelab/templates/drake"}]'
 *
 * Run with: npm run db:seed
 */

export interface TemplateSeedEntry {
  name: string;
  imageUrl: string;
  category: string;
  imagePublicId?: string;
}

export function parseTemplateSeedData(raw: string | undefined): TemplateSeedEntry[] {
  if (!raw || raw.trim() === '') return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error('TEMPLATE_SEED_DATA must be a JSON array');
  }
  return parsed.map((item, index) => {
    const entry = item as Record<string, unknown>;
    const name = entry.name;
    const imageUrl = entry.imageUrl;
    const category = entry.category;
    if (typeof name !== 'string' || name.trim() === '') {
      throw new Error(`TEMPLATE_SEED_DATA[${index}].name is required`);
    }
    if (typeof imageUrl !== 'string' || imageUrl.trim() === '') {
      throw new Error(`TEMPLATE_SEED_DATA[${index}].imageUrl is required`);
    }
    if (typeof category !== 'string' || category.trim() === '') {
      throw new Error(`TEMPLATE_SEED_DATA[${index}].category is required`);
    }
    const result: TemplateSeedEntry = {
      name: name.trim(),
      imageUrl: imageUrl.trim(),
      category: category.trim(),
    };
    if (typeof entry.imagePublicId === 'string') {
      result.imagePublicId = entry.imagePublicId;
    }
    return result;
  });
}

async function main(): Promise<void> {
  const entries = parseTemplateSeedData(process.env.TEMPLATE_SEED_DATA);
  const prisma = new PrismaClient();
  try {
    if (entries.length === 0) {
      console.log(
        'No TEMPLATE_SEED_DATA configured — skipping template seed. ' +
          'Upload template images to Cloudinary (or any CDN you control) and provide them ' +
          'via TEMPLATE_SEED_DATA. See README "Seeding templates".',
      );
      return;
    }
    for (const entry of entries) {
      const existing = await prisma.template.findFirst({
        where: { name: entry.name, imageUrl: entry.imageUrl },
      });
      if (existing) {
        console.log(`Skipping existing template: ${entry.name}`);
        continue;
      }
      await prisma.template.create({
        data: {
          name: entry.name,
          imageUrl: entry.imageUrl,
          category: entry.category,
          imagePublicId: entry.imagePublicId ?? null,
          isActive: true,
        },
      });
      console.log(`Seeded template: ${entry.name} (${entry.category})`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
