import type { TemplateSection } from "@/lib/api/types";

export const SIZE_PRESETS = [
  { id: "square", label: "Square", width: 800, height: 800 },
  { id: "portrait", label: "Portrait", width: 800, height: 1000 },
  { id: "landscape", label: "Landscape", width: 1000, height: 750 },
  { id: "story", label: "Story", width: 720, height: 1280 },
] as const;

export interface FontOption {
  id: string;
  label: string;
  /** Stack used as Fabric `fontFamily`. Devanagari-capable faces trail the
   *  Latin ones so Hindi text falls back instead of rendering as tofu. */
  value: string;
}

export const FONT_OPTIONS: FontOption[] = [
  {
    id: "impact",
    label: "Impact meme",
    value: "'Arial Black', Arial, 'Noto Sans Devanagari', sans-serif",
  },
  {
    id: "geist",
    label: "Geist",
    value: "'Geist', 'Noto Sans Devanagari', Arial, sans-serif",
  },
  {
    id: "arial",
    label: "Arial",
    value: "Arial, Helvetica, 'Noto Sans Devanagari', sans-serif",
  },
  {
    id: "georgia",
    label: "Georgia",
    value: "Georgia, 'Times New Roman', 'Noto Sans Devanagari', serif",
  },
  { id: "mono", label: "Mono", value: "'Geist Mono', 'Courier New', monospace" },
  {
    id: "devanagari",
    label: "हिंदी · Devanagari",
    value: "'Noto Sans Devanagari', 'Mangal', 'Nirmala UI', Arial, sans-serif",
  },
];

export const DEFAULT_FONT = FONT_OPTIONS[0].value;

export interface TextStylePatch {
  fontFamily: string;
  fontSize: number;
  fontWeight: "normal" | "bold";
  fontStyle: "normal" | "italic";
  fill: string;
  stroke: string;
  strokeWidth: number;
  textAlign: "left" | "center" | "right";
  lineHeight: number;
  charSpacing: number;
  textBackgroundColor: string;
  sample: string;
  sampleHindi?: string;
}

export interface TextPreset {
  id: string;
  label: string;
  description: string;
  position: "top" | "bottom" | "center";
  style: TextStylePatch;
}

/** Meme text presets. Applying a preset to a selected text object restyles it;
 *  with nothing selected it creates a new text box at the preset position. */
export const TEXT_PRESETS: TextPreset[] = [
  {
    id: "classic",
    label: "Classic meme",
    description: "White Impact, black outline — top / bottom caption",
    position: "top",
    style: {
      fontFamily: "'Arial Black', Arial, sans-serif",
      fontSize: 52,
      fontWeight: "bold",
      fontStyle: "normal",
      fill: "#ffffff",
      stroke: "#000000",
      strokeWidth: 3,
      textAlign: "center",
      lineHeight: 1.1,
      charSpacing: 0,
      textBackgroundColor: "",
      sample: "TOP TEXT",
    },
  },
  {
    id: "classic-bottom",
    label: "Classic bottom",
    description: "Same classic look for the punchline at the bottom",
    position: "bottom",
    style: {
      fontFamily: "'Arial Black', Arial, sans-serif",
      fontSize: 52,
      fontWeight: "bold",
      fontStyle: "normal",
      fill: "#ffffff",
      stroke: "#000000",
      strokeWidth: 3,
      textAlign: "center",
      lineHeight: 1.1,
      charSpacing: 0,
      textBackgroundColor: "",
      sample: "BOTTOM TEXT",
    },
  },
  {
    id: "clean",
    label: "Clean type",
    description: "Geist, near-black on transparent — modern editorial",
    position: "bottom",
    style: {
      fontFamily: "'Geist', 'Noto Sans Devanagari', Arial, sans-serif",
      fontSize: 40,
      fontWeight: "bold",
      fontStyle: "normal",
      fill: "#111111",
      stroke: "",
      strokeWidth: 0,
      textAlign: "center",
      lineHeight: 1.25,
      charSpacing: 0,
      textBackgroundColor: "",
      sample: "Clean caption",
    },
  },
  {
    id: "caption-bar",
    label: "Caption bar",
    description: "Dark text on a solid bar behind the words",
    position: "bottom",
    style: {
      fontFamily: "'Geist', 'Noto Sans Devanagari', Arial, sans-serif",
      fontSize: 36,
      fontWeight: "bold",
      fontStyle: "normal",
      fill: "#111111",
      stroke: "",
      strokeWidth: 0,
      textAlign: "center",
      lineHeight: 1.3,
      charSpacing: 0,
      textBackgroundColor: "#ffffff",
      sample: "Caption",
    },
  },
  {
    id: "hindi",
    label: "हिंदी meme",
    description: "Devanagari-capable font, classic white + outline",
    position: "top",
    style: {
      fontFamily: "'Noto Sans Devanagari', 'Mangal', Arial, sans-serif",
      fontSize: 50,
      fontWeight: "bold",
      fontStyle: "normal",
      fill: "#ffffff",
      stroke: "#000000",
      strokeWidth: 2.5,
      textAlign: "center",
      lineHeight: 1.3,
      charSpacing: 0,
      textBackgroundColor: "",
      sample: "ऊपर का टेक्स्ट",
      sampleHindi: "ऊपर का टेक्स्ट",
    },
  },
];

export const STICKER_GLYPHS = [
  "😀", "😂", "🤣", "😍", "😎", "🥺", "😭", "😡",
  "🔥", "💯", "👑", "❤️", "👍", "👎", "🙏", "💀",
  "🎉", "⭐", "💥", "🤔", "😴", "🥲", "🫡", "🐸",
] as const;

/** Solid, restrained canvas background swatches (no stock imagery). */
export const BG_SWATCHES = [
  "#ffffff", "#f5f5f4", "#e7e5e4", "#111111", "#292524",
  "#f97316", "#fef3c7", "#fee2e2", "#dbeafe", "#dcfce7",
  "#f5d0fe", "#1e3a5f",
] as const;

export type TemplateBrowseSection = "all" | TemplateSection;

export const TEMPLATE_SECTIONS: Array<{ id: TemplateBrowseSection; label: string }> = [
  { id: "all", label: "All" },
  { id: "trending", label: "Trending" },
  { id: "new", label: "New" },
  { id: "india", label: "Popular in India" },
  { id: "global", label: "Global" },
  { id: "classic", label: "Classic" },
];

export const FAVORITES_KEY = "bakaiti-editor-favorite-templates";
export const RECENT_KEY = "bakaiti-editor-recent-templates";
export const DRAFT_PREFIX = "bakaiti-editor-draft:";

export interface SavedTemplateRef {
  id: string;
  name: string;
  imageUrl: string;
}

export function readSavedTemplates(key: string): SavedTemplateRef[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (t): t is SavedTemplateRef =>
        typeof t === "object" && t !== null &&
        typeof (t as SavedTemplateRef).id === "string" &&
        typeof (t as SavedTemplateRef).imageUrl === "string",
    );
  } catch {
    return [];
  }
}

export function writeSavedTemplates(key: string, list: SavedTemplateRef[]): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(list.slice(0, 48)));
  } catch {
    // Storage full/blocked — favourites/recent are best-effort only.
  }
}
