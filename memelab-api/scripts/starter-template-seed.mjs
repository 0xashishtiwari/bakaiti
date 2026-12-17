/**
 * Starter catalogue -> TEMPLATE_SEED_DATA filter.
 *
 * Reads ../bakaiti_indian_meme_starter_100.json and prints, on stdout, the
 * JSON array shape expected by prisma/seed.ts — but ONLY for entries that
 * are explicitly publishable AND have a verified direct image URL. The
 * manifest now carries verified Imgflip blank-template URLs for every
 * entry (publishable=true), so all of them pass this filter. It never
 * writes to the database directly.
 *
 * Usage:
 *   node scripts/starter-template-seed.mjs > seed.json
 *   TEMPLATE_SEED_DATA="$(cat seed.json)" npm run db:seed
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const manifestPath = join(here, "..", "bakaiti_indian_meme_starter_100.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const items = Array.isArray(manifest.items) ? manifest.items : [];

const eligible = items.filter(
  (item) =>
    item.publishable === true &&
    item.image_url_status === "verified_direct_image" &&
    typeof item.image_url === "string" &&
    item.image_url.trim() !== "",
);

const seedData = eligible.map((item) => ({
  name: item.name,
  imageUrl: item.image_url,
  category: item.category,
}));

process.stdout.write(`${JSON.stringify(seedData, null, 2)}\n`);
process.stderr.write(
  `starter-template-seed: ${eligible.length}/${items.length} entries eligible ` +
    `(publishable + verified image). ${items.length - eligible.length} held back for rights/assets.\n`,
);
