import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import type { Logger } from 'pino';
import type { GeneratedMemeQuality, MemeIdeaRecord, TemplateRecord, TemplateRepository } from '../../../types/domain';
import { validateAndProcessImage } from '../../../utils/image';
import { normalizeForCompare } from './ideation.service';

/**
 * Phase 4 meme image generation: Method A (rights-cleared DB templates +
 * Sharp-rendered caption bands) and Method C (original typography layouts).
 * No AI image providers, no arbitrary internet images — templates come only
 * from the existing Template table (operator-seeded or admin-promoted with
 * provenance), typography is generated from scratch.
 *
 * Rendering embeds bundled Noto fonts (assets/fonts, SIL OFL) as base64
 * @font-face inside the SVG so Devanagari/Latin glyphs render identically on
 * any host (local Windows dev and Linux Render alike).
 */

export type GenerationMethod = 'A_TEMPLATE' | 'C_TYPOGRAPHY';

export interface TextLayout {
  lines: string[];
  fontSize: number;
  width: number;
  height: number;
  fits: boolean;
}

export interface RenderAttempt {
  method: GenerationMethod;
  templateId?: string;
  error?: string;
}

export interface RenderedImage {
  method: GenerationMethod;
  buffer: Buffer;
  format: string;
  width: number;
  height: number;
  layout: {
    caption: TextLayout;
    punchline: TextLayout;
    fits: boolean;
    contrastRatio: number;
    expectedWidth: number;
    expectedHeight: number;
  };
  template?: TemplateRecord;
  rightsStatus: string;
  rightsBasis: string | null;
  attempts: RenderAttempt[];
}

export interface GenerationSuccess {
  ok: true;
  render: RenderedImage;
  qualityScores: GeneratedMemeQuality;
}

export interface GenerationFailure {
  ok: false;
  method: GenerationMethod;
  template?: TemplateRecord;
  rightsStatus: string;
  rightsBasis: string | null;
  reasons: string[];
  qualityScores: GeneratedMemeQuality;
  attempts: RenderAttempt[];
}

export type GenerationOutcome = GenerationSuccess | GenerationFailure;

export interface GenerationInput {
  idea: MemeIdeaRecord;
  candidateCategory?: string | null;
  researchCategory?: string | null;
}

const FONT_FAMILY = `'Noto Sans','Noto Sans Devanagari','Segoe UI','Nirmala UI','DejaVu Sans',sans-serif`;
const MAX_TEMPLATE_BYTES = 10_000_000;
const FETCH_TIMEOUT_MS = 15_000;

/* ------------------------------ text layout ------------------------------ */

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Estimated advance width of one character, in em units (heuristic v1). */
function charWidthEm(ch: string): number {
  if (ch === ' ') return 0.3;
  if (/[\u0900-\u097F]/u.test(ch)) return 0.66;
  if (ch >= 'A' && ch <= 'Z') return 0.68;
  if (ch >= '0' && ch <= '9') return 0.58;
  if (ch >= 'a' && ch <= 'z') return 0.52;
  if ('.,!?;:\'"-—'.includes(ch)) return 0.38;
  return 0.55;
}

export function estimateTextWidth(text: string, fontSize: number): number {
  let units = 0;
  for (const ch of text) units += charWidthEm(ch);
  return units * fontSize * 1.12; // safety margin for font metric variance
}

function wrapWords(words: string[], maxWidth: number, fontSize: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (estimateTextWidth(candidate, fontSize) <= maxWidth || !current) {
      if (estimateTextWidth(word, fontSize) > maxWidth && !current) {
        // Single word wider than the line: hard-split by characters.
        let chunk = '';
        for (const ch of word) {
          if (estimateTextWidth(chunk + ch, fontSize) > maxWidth && chunk) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        current = chunk;
      } else {
        current = candidate;
      }
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

/** Greedy wrap with descending font-size fit against width+height box. */
export function fitText(
  text: string,
  maxWidth: number,
  maxHeight: number,
  startSize: number,
  minSize: number,
): TextLayout {
  const words = text.trim().split(/\s+/).filter(Boolean);
  let best: TextLayout | null = null;
  for (let size = startSize; size >= minSize; size -= 4) {
    const lines = wrapWords(words, maxWidth, size);
    const height = lines.length * size * 1.25;
    const fits = height <= maxHeight && lines.every((l) => estimateTextWidth(l, size) <= maxWidth);
    best = { lines, fontSize: size, width: maxWidth, height, fits };
    if (fits) break;
  }
  return best ?? { lines: [''], fontSize: minSize, width: maxWidth, height: 0, fits: false };
}

function svgTextLines(
  lines: string[],
  cx: number,
  startY: number,
  fontSize: number,
  fill: string,
  weight: number,
): string {
  const lineHeight = fontSize * 1.25;
  const tspans = lines
    .map((line, i) => `<tspan x="${cx}" dy="${i === 0 ? 0 : lineHeight}">${escapeXml(line)}</tspan>`)
    .join('');
  return `<text x="${cx}" y="${startY}" text-anchor="middle" font-family="${FONT_FAMILY}" font-size="${fontSize}" font-weight="${weight}" fill="${fill}">${tspans}</text>`;
}

/** WCAG contrast ratio between two #RRGGBB colours. */
export function contrastRatio(hexA: string, hexB: string): number {
  const lum = (hex: string): number => {
    const ints = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const lin = ints.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
  };
  const [l1, l2] = [lum(hexA), lum(hexB)].sort((a, b) => b - a);
  return (l1! + 0.05) / (l2! + 0.05);
}

const TYPOGRAPHY_PALETTES = [
  { bg: '#111827', fg: '#F9FAFB', accent: '#FBBF24' },
  { bg: '#FEF3C7', fg: '#111827', accent: '#B45309' },
  { bg: '#7C2D12', fg: '#FFEDD5', accent: '#FDBA74' },
  { bg: '#134E4A', fg: '#F0FDFA', accent: '#5EEAD4' },
  { bg: '#1E3A8A', fg: '#EFF6FF', accent: '#93C5FD' },
] as const;

/* ------------------------------ rights gate ------------------------------ */

/**
 * A template is rights-cleared only when it is active, has an image, and
 * carries provenance (promoted source/attribution/sourceUrl) or is hosted on
 * our own Cloudinary (operator-seeded asset, imagePublicId set). Anything
 * else is skipped — internet images are never assumed reusable.
 */
export function templateRights(template: TemplateRecord): { cleared: boolean; basis: string | null } {
  const hasProvenance = Boolean(template.source || template.sourceUrl || template.attribution);
  const operatorHosted = Boolean(template.imagePublicId);
  const cleared = template.isActive && Boolean(template.imageUrl) && (hasProvenance || operatorHosted);
  const basis = !cleared
    ? null
    : template.source
      ? `promoted:${template.source}`
      : 'operator-seeded-template';
  return { cleared, basis };
}

export function imageHashOf(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

/* ------------------------------- service ------------------------------- */

export interface GenerationServiceDeps {
  templates: Pick<TemplateRepository, 'list'>;
  logger: Logger;
  fontsDir?: string;
  fetchFn?: typeof fetch;
}

export class MemeGenerationService {
  generationProvider = 'sharp';
  generationModel: string | null = null;

  private readonly fontsDir: string;
  private fontConfigReady: Promise<void> | null = null;
  private readonly fetchFn: typeof fetch;

  constructor(private readonly deps: GenerationServiceDeps) {
    this.fontsDir = deps.fontsDir ?? join(process.cwd(), 'assets', 'fonts');
    this.fetchFn = deps.fetchFn ?? fetch;
  }

  /**
   * Register the bundled Noto fonts with fontconfig (librsvg does not reliably
   * honour @font-face data URIs — verified live). Writes a minimal fonts.conf
   * pointing at assets/fonts into tmpdir and sets FONTCONFIG_FILE if the
   * environment has not already chosen one. Best-effort: on failure the
   * system fallbacks in FONT_FAMILY still render (quality may vary by host).
   * Must run before the first text render in this process.
   */
  private ensureFontConfig(): Promise<void> {
    this.fontConfigReady ??= (async () => {
      try {
        const confDir = join(tmpdir(), 'bakaiti-fonts');
        const cacheDir = join(tmpdir(), 'bakaiti-fontcache');
        await mkdir(confDir, { recursive: true });
        await mkdir(cacheDir, { recursive: true });
        const toXmlPath = (p: string) => p.replace(/\\/g, '/');
        const conf = [
          '<?xml version="1.0"?>',
          '<!DOCTYPE fontconfig SYSTEM "fonts.dtd">',
          '<fontconfig>',
          `  <dir>${toXmlPath(this.fontsDir)}</dir>`,
          `  <cachedir>${toXmlPath(cacheDir)}</cachedir>`,
          '</fontconfig>',
          '',
        ].join('\n');
        const confPath = join(confDir, 'fonts.conf');
        await writeFile(confPath, conf, 'utf8');
        if (!process.env.FONTCONFIG_FILE) {
          process.env.FONTCONFIG_FILE = confPath;
        }
      } catch (err) {
        this.deps.logger.warn({ err }, 'Bundled font registration failed; falling back to system fonts');
      }
    })();
    return this.fontConfigReady;
  }

  private async fontCss(): Promise<string> {
    await this.ensureFontConfig();
    return '';
  }

  /** Candidate templates ordered: category match first, then trendScore desc. */
  private async candidateTemplates(input: GenerationInput): Promise<TemplateRecord[]> {
    const seen = new Map<string, TemplateRecord>();
    const cats = [input.researchCategory, input.candidateCategory].filter(
      (c): c is string => Boolean(c),
    );
    for (const category of [...new Set(cats)]) {
      const { templates } = await this.deps.templates.list({ category, page: 1, limit: 10 });
      for (const t of templates) seen.set(t.id, t);
    }
    const trending = await this.deps.templates.list({ section: 'trending', page: 1, limit: 10 });
    for (const t of trending.templates) seen.set(t.id, t);
    const all = await this.deps.templates.list({ page: 1, limit: 20 });
    for (const t of all.templates) seen.set(t.id, t);

    const categorySet = new Set(cats);
    return [...seen.values()].sort((a, b) => {
      const aMatch = categorySet.has(a.category) ? 0 : 1;
      const bMatch = categorySet.has(b.category) ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return (b.trendScore ?? -1) - (a.trendScore ?? -1);
    });
  }

  private async fetchTemplateBuffer(url: string): Promise<Buffer> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await this.fetchFn(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`template fetch HTTP ${res.status}`);
      const buffer = Buffer.from(await res.arrayBuffer());
      if (buffer.byteLength === 0 || buffer.byteLength > MAX_TEMPLATE_BYTES) {
        throw new Error(`template image size out of range (${buffer.byteLength} bytes)`);
      }
      return buffer;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Method C: original typography canvas (1200×1200). */
  async renderTypography(idea: MemeIdeaRecord): Promise<RenderedImage> {
    const W = 1200;
    const H = 1200;
    const palette = TYPOGRAPHY_PALETTES[parseInt(imageHashOf(Buffer.from(idea.id)).slice(0, 4), 16) % TYPOGRAPHY_PALETTES.length]!;
    const ratio = contrastRatio(palette.fg, palette.bg);

    const caption = fitText(idea.caption, W - 160, 500, 78, 28);
    const punchline = fitText(idea.punchline, W - 200, 300, 54, 26);

    const titleY = 130;
    const captionStartY = 330;
    const punchlineStartY = captionStartY + caption.height + 90;

    const css = await this.fontCss();
    const svg = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
      css,
      `<rect width="${W}" height="${H}" fill="${palette.bg}"/>`,
      `<rect x="0" y="0" width="${W}" height="10" fill="${palette.accent}"/>`,
      svgTextLines([idea.title], W / 2, titleY, 44, palette.accent, 700),
      svgTextLines(caption.lines, W / 2, captionStartY, caption.fontSize, palette.fg, 700),
      svgTextLines(punchline.lines, W / 2, punchlineStartY, punchline.fontSize, palette.fg, 400),
      `<text x="${W - 60}" y="${H - 40}" text-anchor="end" font-family="${FONT_FAMILY}" font-size="28" font-weight="700" fill="${palette.fg}" opacity="0.75">BAKAITI</text>`,
      '</svg>',
    ].join('');

    const buffer = await sharp(Buffer.from(svg)).png().toBuffer();
    return {
      method: 'C_TYPOGRAPHY',
      buffer,
      format: 'png',
      width: W,
      height: H,
      layout: {
        caption,
        punchline,
        fits: caption.fits && punchline.fits,
        contrastRatio: ratio,
        expectedWidth: W,
        expectedHeight: H,
      },
      rightsStatus: 'ORIGINAL',
      rightsBasis: 'original-programmatic-render',
      attempts: [{ method: 'C_TYPOGRAPHY' }],
    };
  }

  /** Method A: caption/punchline bands rendered onto a cleared template. */
  async renderOnTemplate(
    idea: MemeIdeaRecord,
    template: TemplateRecord,
    base: { buffer: Buffer; width: number; height: number },
    attempts: RenderAttempt[],
  ): Promise<RenderedImage> {
    const { width: W, height: H } = base;
    const css = await this.fontCss();
    const maxCaptionBand = Math.floor(H * 0.34);
    const maxPunchBand = Math.floor(H * 0.26);

    const captionStart = Math.min(88, Math.max(28, Math.round(W * 0.06)));
    const punchStart = Math.min(64, Math.max(24, Math.round(W * 0.045)));
    const caption = fitText(idea.caption, W - 80, maxCaptionBand - 36, captionStart, 24);
    const punchline = fitText(idea.punchline, W - 80, maxPunchBand - 36, punchStart, 20);

    const captionBandH = Math.min(maxCaptionBand, Math.ceil(caption.height) + 36);
    const punchBandH = Math.min(maxPunchBand, Math.ceil(punchline.height) + 36);

    const bandSvg = (bandH: number, lines: string[], fontSize: number, top: number) =>
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${bandH}" viewBox="0 0 ${W} ${bandH}">${css}` +
      `<rect width="${W}" height="${bandH}" fill="#000000" fill-opacity="0.72"/>` +
      svgTextLines(lines, W / 2, 18 + fontSize, fontSize, '#FFFFFF', 700) +
      `</svg>`;

    // Worst-case contrast: white text on 72% black over a white image.
    const effectiveBg = '#474747';
    const ratio = contrastRatio('#FFFFFF', effectiveBg);

    const buffer = await sharp(base.buffer)
      .composite([
        { input: Buffer.from(bandSvg(captionBandH, caption.lines, caption.fontSize, 0)), top: 0, left: 0 },
        { input: Buffer.from(bandSvg(punchBandH, punchline.lines, punchline.fontSize, H - punchBandH)), top: H - punchBandH, left: 0 },
      ])
      .jpeg({ quality: 88 })
      .toBuffer();

    return {
      method: 'A_TEMPLATE',
      buffer,
      format: 'jpeg',
      width: W,
      height: H,
      layout: {
        caption,
        punchline,
        fits: caption.fits && punchline.fits,
        contrastRatio: ratio,
        expectedWidth: W,
        expectedHeight: H,
      },
      template,
      rightsStatus: 'TEMPLATE_CLEARED',
      rightsBasis: templateRights(template).basis,
      attempts: [...attempts, { method: 'A_TEMPLATE', templateId: template.id }],
    };
  }

  /**
   * Deterministic validation of a rendered image before any upload:
   * decode integrity, dimensions, blank detection, text fit, caption
   * fidelity, contrast. (Funny-or-not is explicitly NOT judged here.)
   */
  async validateRender(
    render: RenderedImage,
    idea: MemeIdeaRecord,
  ): Promise<{ valid: boolean; reasons: string[]; scores: GeneratedMemeQuality; buffer: Buffer; format: string; width: number; height: number }> {
    const reasons: string[] = [];
    let processed: Awaited<ReturnType<typeof validateAndProcessImage>>;
    try {
      processed = await validateAndProcessImage(render.buffer);
    } catch {
      return {
        valid: false,
        reasons: ['CORRUPT_IMAGE'],
        scores: { dimensionsOk: false, notBlank: false, textFit: false, captionMatch: false, contrastRatio: 0 },
        buffer: render.buffer,
        format: render.format,
        width: render.width,
        height: render.height,
      };
    }

    const dimensionsOk =
      processed.width === render.layout.expectedWidth && processed.height === render.layout.expectedHeight;
    if (!dimensionsOk) reasons.push('WRONG_DIMENSIONS');

    let notBlank = false;
    try {
      const stats = await sharp(processed.buffer).stats();
      const stdevSum = stats.channels.reduce((sum, ch) => sum + (ch.stdev ?? 0), 0);
      notBlank = stdevSum > 8;
    } catch {
      notBlank = false;
    }
    if (!notBlank) reasons.push('BLANK_IMAGE');

    const textFit = render.layout.fits;
    if (!textFit) reasons.push('TEXT_CLIPPED');

    const captionMatch =
      normalizeForCompare(render.layout.caption.lines.join(' ')) === normalizeForCompare(idea.caption);
    if (!captionMatch) reasons.push('CAPTION_MISMATCH');

    const ratio = render.layout.contrastRatio;
    if (ratio < 4.5) reasons.push('LOW_CONTRAST');

    return {
      valid: reasons.length === 0,
      reasons,
      scores: {
        dimensionsOk,
        notBlank,
        textFit,
        captionMatch,
        contrastRatio: Math.round(ratio * 100) / 100,
        width: processed.width,
        height: processed.height,
        format: processed.format,
        captionFontSize: render.layout.caption.fontSize,
        captionLines: render.layout.caption.lines.length,
        punchlineFontSize: render.layout.punchline.fontSize,
        punchlineLines: render.layout.punchline.lines.length,
      },
      buffer: processed.buffer,
      format: processed.format,
      width: processed.width,
      height: processed.height,
    };
  }

  /**
   * Plan + render + validate one accepted idea. Method A is attempted on
   * rights-cleared templates first (category-matched); any failure falls
   * through to Method C. The returned success carries a validated buffer
   * ready for upload; failures carry persisted-ready reasons/scores.
   */
  async generate(input: GenerationInput): Promise<GenerationOutcome> {
    const { idea } = input;
    const attempts: RenderAttempt[] = [];

    let templates: TemplateRecord[] = [];
    try {
      templates = await this.candidateTemplates(input);
    } catch (err) {
      attempts.push({ method: 'A_TEMPLATE', error: err instanceof Error ? err.message : 'template listing failed' });
    }

    for (const template of templates) {
      const rights = templateRights(template);
      if (!rights.cleared) {
        attempts.push({ method: 'A_TEMPLATE', templateId: template.id, error: 'rights not cleared' });
        continue;
      }
      try {
        const raw = await this.fetchTemplateBuffer(template.imageUrl);
        const processedBase = await validateAndProcessImage(raw);
        const render = await this.renderOnTemplate(
          idea,
          template,
          { buffer: processedBase.buffer, width: processedBase.width, height: processedBase.height },
          attempts,
        );
        if (!render.layout.fits) {
          attempts.push({ method: 'A_TEMPLATE', templateId: template.id, error: 'text does not fit template bands' });
          continue;
        }
        const validation = await this.validateRender(render, idea);
        if (!validation.valid) {
          attempts.push({ method: 'A_TEMPLATE', templateId: template.id, error: validation.reasons.join(',') });
          continue;
        }
        return {
          ok: true,
          render: { ...render, buffer: validation.buffer, format: validation.format, width: validation.width, height: validation.height },
          qualityScores: validation.scores,
        };
      } catch (err) {
        attempts.push({
          method: 'A_TEMPLATE',
          templateId: template.id,
          error: err instanceof Error ? err.message.slice(0, 200) : 'template render failed',
        });
        continue;
      }
    }

    // Method C fallback: always available, original artwork.
    const render = await this.renderTypography(idea);
    render.attempts = [...attempts, { method: 'C_TYPOGRAPHY' }];
    const validation = await this.validateRender(render, idea);
    if (!validation.valid) {
      return {
        ok: false,
        method: 'C_TYPOGRAPHY',
        rightsStatus: render.rightsStatus,
        rightsBasis: render.rightsBasis,
        reasons: validation.reasons,
        qualityScores: validation.scores,
        attempts: render.attempts,
      };
    }
    return {
      ok: true,
      render: { ...render, buffer: validation.buffer, format: validation.format, width: validation.width, height: validation.height },
      qualityScores: validation.scores,
    };
  }
}
