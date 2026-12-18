"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  Bold,
  BringToFront,
  Copy,
  Download,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  GripVertical,
  Hand,
  Heart,
  ImagePlus,
  Italic,
  Keyboard,
  Layers,
  LayoutGrid,
  Lock,
  LockOpen,
  Maximize2,
  Minus,
  MousePointer2,
  Palette,
  Plus,
  Redo2,
  RotateCw,
  Search,
  SendToBack,
  Shapes,
  SlidersHorizontal,
  Smile,
  Trash2,
  Type,
  Undo2,
  Upload,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  Canvas,
  Circle,
  FabricImage,
  IText,
  Polygon,
  Rect,
  Shadow,
  Textbox,
  Triangle,
  type FabricObject,
} from "fabric";
import { useAuth } from "@/hooks/use-auth";
import { useTemplateCategories, useTemplates } from "@/hooks/use-templates";
import { useCreatePost, useUpdatePost } from "@/hooks/use-posts";
import { postsApi, templatesApi } from "@/lib/api/endpoints";
import { ApiError, isCancellation } from "@/lib/api/errors";
import type { TemplateItem } from "@/lib/api/types";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { AnimatePresence, motion } from "framer-motion";
import { ErrorState, UnauthenticatedPrompt } from "@/components/feedback-states";
import { cn } from "@/lib/utils";
import {
  BG_SWATCHES,
  DRAFT_PREFIX,
  FAVORITES_KEY,
  FONT_OPTIONS,
  RECENT_KEY,
  SIZE_PRESETS,
  STICKER_GLYPHS,
  TEMPLATE_SECTIONS,
  TEXT_PRESETS,
  readSavedTemplates,
  writeSavedTemplates,
  type SavedTemplateRef,
  type TemplateBrowseSection,
  type TextPreset,
} from "./editor-presets";
import {
  ColorField,
  NumberField,
  SectionTitle,
  Segmented,
  SliderField,
} from "./editor-controls";

/* ------------------------------ types/helpers ------------------------------ */

type SelectionKind = "text" | "image" | "shape" | "other" | "multi" | null;
type PanelTab = "templates" | "uploads" | "text" | "stickers" | "shapes" | "backgrounds";
type RightTab = "props" | "layers";

interface TextSel {
  text: string;
  fontFamily: string;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  fill: string;
  stroke: string;
  strokeWidth: number;
  textAlign: "left" | "center" | "right" | "justify";
  lineHeight: number;
  charSpacing: number;
  textBackgroundColor: string;
  shadow: boolean;
  boxWidth: number;
}

interface ObjSel {
  opacity: number;
  angle: number;
  left: number;
  top: number;
  scalePct: number;
  flipX: boolean;
  flipY: boolean;
  fill: string;
  stroke: string;
  strokeWidth: number;
}

interface CropSel {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface LayerInfo {
  id: string;
  obj: FabricObject;
  label: string;
  detail: string;
  visible: boolean;
  locked: boolean;
  isBase: boolean;
  isActive: boolean;
}

interface UploadItem {
  id: string;
  url: string;
  name: string;
}

interface HistoryEntry {
  data: unknown;
  baseIndex: number;
  width: number;
  height: number;
  bg: string;
}

interface DraftData {
  v: 1;
  savedAt: number;
  canvasJson: unknown;
  baseIndex: number;
  width: number;
  height: number;
  sizePreset: string;
  bgColor: string;
  caption: string;
  docName: string;
}

const PANEL_ITEMS: Array<{ id: PanelTab; label: string; icon: LucideIcon }> = [
  { id: "templates", label: "Templates", icon: LayoutGrid },
  { id: "uploads", label: "Uploads", icon: ImagePlus },
  { id: "text", label: "Text", icon: Type },
  { id: "stickers", label: "Stickers", icon: Smile },
  { id: "shapes", label: "Shapes", icon: Shapes },
  { id: "backgrounds", label: "Backgrounds", icon: Palette },
];

function isTextObject(obj: FabricObject): boolean {
  return obj.type === "i-text" || obj.type === "text" || obj.type === "textbox";
}

function kindOf(obj: FabricObject): Exclude<SelectionKind, null> {
  if (obj.type === "activeSelection") return "multi";
  if (isTextObject(obj)) return "text";
  if (obj.type === "image") return "image";
  if (["rect", "circle", "triangle", "polygon", "path", "line", "ellipse"].includes(obj.type)) return "shape";
  return "other";
}

/** Colour inputs need #rrggbb; gradients/patterns/named colours fall back. */
function toHexColor(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const v = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v;
  if (/^#[0-9a-f]{3}$/i.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(v);
  if (rgb) {
    return `#${[rgb[1], rgb[2], rgb[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`;
  }
  return fallback;
}

function setProps(obj: FabricObject, patch: Record<string, unknown>): void {
  (obj as unknown as { set: (p: Record<string, unknown>) => void }).set(patch);
  obj.dirty = true;
}

function dataUrlToFile(dataUrl: string, name: string): File {
  const [header, data] = dataUrl.split(",");
  const mime = /:(.*?);/.exec(header)?.[1] ?? "image/png";
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], name, { type: mime });
}

function starPoints(outer: number, inner: number, points: number): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI / points) * i - Math.PI / 2;
    pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
  }
  return pts;
}

const numberOr = (v: unknown, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? v : fallback;

/* --------------------------------- editor --------------------------------- */

export function MemeEditor({
  templateId,
  postId,
  imageUrl,
  imageName,
}: {
  templateId?: string;
  postId?: string;
  imageUrl?: string;
  imageName?: string;
}) {
  const { user, status, error: authError, refresh } = useAuth();
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const fabricRef = useRef<Canvas | null>(null);
  const baseImageRef = useRef<FabricObject | null>(null);
  const suppressHistoryRef = useRef(false);
  const historyRef = useRef<{ stack: HistoryEntry[]; index: number }>({ stack: [], index: -1 });
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceBaseOnUploadRef = useRef(false);
  const clipboardRef = useRef<FabricObject | null>(null);
  const idMapRef = useRef(new WeakMap<FabricObject, string>());
  const nameMapRef = useRef(new WeakMap<FabricObject, string>());
  const idCounterRef = useRef(0);
  const canvasSizeRef = useRef({ width: 800, height: 800 });
  const bgColorRef = useRef("#ffffff");
  const captionRef = useRef("");
  const docNameRef = useRef("Untitled meme");
  const sizePresetRef = useRef<string>("square");
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nudgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewportRef = useRef({ z: 1, x: 0, y: 0, cw: 0, ch: 0, mode: "fit" as "fit" | "custom" });
  const panRef = useRef({ active: false, lastX: 0, lastY: 0 });
  const spacePanRef = useRef(false);
  const panModeRef = useRef(false);
  const pendingDraftRef = useRef<DraftData | null>(null);

  // Panels render either as desktop sidebars or mobile sheets — never both —
  // so form controls keep unique ids at any viewport.
  const [isDesktop, setIsDesktop] = useState<boolean>(
    () => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  const draftKey = `${DRAFT_PREFIX}${postId ?? templateId ?? imageUrl ?? "new"}`;

  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [publishedPostId, setPublishedPostId] = useState<string | null>(null);
  const [editingAuthorId, setEditingAuthorId] = useState<string | null>(null);

  const [docName, setDocName] = useState(postId ? "Edit meme" : "Untitled meme");
  useEffect(() => {
    docNameRef.current = docName;
  }, [docName]);
  const [draftStatus, setDraftStatus] = useState("");
  const [pendingDraft, setPendingDraft] = useState<DraftData | null>(null);

  const [selKind, setSelKind] = useState<SelectionKind>(null);
  const [multiCount, setMultiCount] = useState(0);
  const [isBaseSelected, setIsBaseSelected] = useState(false);
  const [objProps, setObjProps] = useState<ObjSel>({
    opacity: 1, angle: 0, left: 0, top: 0, scalePct: 100,
    flipX: false, flipY: false, fill: "#111111", stroke: "#000000", strokeWidth: 0,
  });
  const [textProps, setTextProps] = useState<TextSel>({
    text: "", fontFamily: FONT_OPTIONS[0].value, fontSize: 52, bold: true, italic: false,
    fill: "#ffffff", stroke: "#000000", strokeWidth: 3, textAlign: "center",
    lineHeight: 1.1, charSpacing: 0, textBackgroundColor: "", shadow: false, boxWidth: 640,
  });
  const [crop, setCrop] = useState<CropSel>({ left: 0, top: 0, right: 0, bottom: 0 });
  const [layers, setLayers] = useState<LayerInfo[]>([]);
  const [renamingObj, setRenamingObj] = useState<FabricObject | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [dragLayerIdx, setDragLayerIdx] = useState<number | null>(null);
  const [dropLayerIdx, setDropLayerIdx] = useState<number | null>(null);

  const [canvasSize, setCanvasSize] = useState({ width: 800, height: 800 });
  useEffect(() => {
    canvasSizeRef.current = canvasSize;
  }, [canvasSize]);
  const [sizePreset, setSizePresetState] = useState<string>("square");
  useEffect(() => {
    sizePresetRef.current = sizePreset;
  }, [sizePreset]);
  const [customW, setCustomW] = useState(800);
  const [customH, setCustomH] = useState(800);
  const [bgColor, setBgColorState] = useState("#ffffff");
  useEffect(() => {
    bgColorRef.current = bgColor;
  }, [bgColor]);
  const [caption, setCaptionState] = useState("");
  useEffect(() => {
    captionRef.current = caption;
  }, [caption]);

  const [zoomPct, setZoomPct] = useState(100);
  const [artRect, setArtRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [panMode, setPanModeState] = useState(false);
  useEffect(() => {
    panModeRef.current = panMode;
  }, [panMode]);
  const [guides, setGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null });

  const [leftTab, setLeftTab] = useState<PanelTab | null>("templates");
  const [rightTab, setRightTab] = useState<RightTab>("props");
  const [leftSheetOpen, setLeftSheetOpen] = useState(false);
  const [rightSheetOpen, setRightSheetOpen] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [uploads, setUploads] = useState<UploadItem[]>([]);

  /* template browsing (preserves /templates discovery behaviour) */
  const [tplView, setTplView] = useState<"browse" | "recent" | "favorites">("browse");
  const [tplSearchInput, setTplSearchInput] = useState("");
  const [tplSearch, setTplSearch] = useState("");
  const [tplSection, setTplSection] = useState<TemplateBrowseSection>("all");
  const [tplCategory, setTplCategory] = useState("");
  const [tplPage, setTplPage] = useState(1);
  const [tplAccumulated, setTplAccumulated] = useState<TemplateItem[]>([]);
  const [favorites, setFavorites] = useState<SavedTemplateRef[]>(() => readSavedTemplates(FAVORITES_KEY));
  const [recents, setRecents] = useState<SavedTemplateRef[]>(() => readSavedTemplates(RECENT_KEY));
  const { categories: tplCategories } = useTemplateCategories();
  const { templates, totalPages: tplTotalPages, loading: tplLoading, error: tplError, refetch: tplRefetch } =
    useTemplates({
      search: tplView === "browse" ? tplSearch || undefined : undefined,
      category: tplView === "browse" ? tplCategory || undefined : undefined,
      section: tplView === "browse" && tplSection !== "all" ? tplSection : undefined,
      page: tplPage,
      limit: 24,
    });

  useEffect(() => {
    const t = setTimeout(() => setTplSearch(tplSearchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [tplSearchInput]);

  // Accumulate pages during render (same adjustment pattern as usePost).
  const [prevTpl, setPrevTpl] = useState<{ list: TemplateItem[]; page: number } | null>(null);
  if (prevTpl === null || prevTpl.list !== templates || prevTpl.page !== tplPage) {
    setPrevTpl({ list: templates, page: tplPage });
    setTplAccumulated((prev) =>
      tplPage === 1 ? templates : [...prev, ...templates.filter((t) => !prev.some((p) => p.id === t.id))],
    );
  }

  const { create, pending: createPending } = useCreatePost();
  const { update, pending: updatePending } = useUpdatePost();
  const publishing = createPending || updatePending;

  /* ------------------------------ viewport ------------------------------ */

  /** Applies the current viewport ref to Fabric and mirrors the logical
   *  artboard rect (for the boundary overlay) into React state. */
  const commitViewport = useCallback(() => {
    const canvas = fabricRef.current;
    const vp = viewportRef.current;
    if (!canvas) return;
    canvas.setViewportTransform([vp.z, 0, 0, vp.z, vp.x, vp.y]);
    setZoomPct(Math.round(vp.z * 100));
    const { width: W, height: H } = canvasSizeRef.current;
    setArtRect({ x: vp.x, y: vp.y, w: W * vp.z, h: H * vp.z });
  }, []);

  const applyViewport = useCallback((forceFit = false) => {
    const canvas = fabricRef.current;
    const vp = viewportRef.current;
    if (!canvas || vp.cw < 10 || vp.ch < 10) return;
    const { width: W, height: H } = canvasSizeRef.current;
    if (forceFit || vp.mode === "fit") {
      vp.z = Math.min((vp.cw - 48) / W, (vp.ch - 48) / H);
      vp.x = (vp.cw - W * vp.z) / 2;
      vp.y = (vp.ch - H * vp.z) / 2;
    }
    commitViewport();
  }, [commitViewport]);

  const applyStageSize = useCallback(() => {
    const canvas = fabricRef.current;
    const stage = stageRef.current;
    const vp = viewportRef.current;
    if (!canvas || !stage) return;
    const cw = stage.clientWidth;
    const ch = stage.clientHeight;
    if (cw < 10 || ch < 10) return;
    vp.cw = cw;
    vp.ch = ch;
    canvas.setDimensions({ width: cw, height: ch });
    applyViewport();
  }, [applyViewport]);

  const fitView = useCallback(() => {
    viewportRef.current.mode = "fit";
    applyViewport(true);
  }, [applyViewport]);

  const zoomByFactor = useCallback(
    (factor: number) => {
      const canvas = fabricRef.current;
      const vp = viewportRef.current;
      if (!canvas || vp.cw < 10) return;
      vp.mode = "custom";
      const z2 = Math.min(4, Math.max(0.05, vp.z * factor));
      const cx = vp.cw / 2;
      const cy = vp.ch / 2;
      const sceneX = (cx - vp.x) / vp.z;
      const sceneY = (cy - vp.y) / vp.z;
      vp.z = z2;
      vp.x = cx - sceneX * z2;
      vp.y = cy - sceneY * z2;
      commitViewport();
    },
    [commitViewport],
  );

  useEffect(() => {
    if (!ready) return;
    const stage = stageRef.current;
    if (!stage) return;
    applyStageSize();
    const ro = new ResizeObserver(() => applyStageSize());
    ro.observe(stage);
    return () => ro.disconnect();
  }, [ready, applyStageSize]);

  /* ------------------------------- history ------------------------------- */

  const [canUndoState, setCanUndoState] = useState(false);
  const [canRedoState, setCanRedoState] = useState(false);
  const syncHistoryButtons = useCallback(() => {
    const { stack, index } = historyRef.current;
    setCanUndoState(index > 0);
    setCanRedoState(index >= 0 && index < stack.length - 1);
  }, []);
  const canUndo = canUndoState;
  const canRedo = canRedoState;

  const makeEntry = useCallback((): HistoryEntry | null => {
    const canvas = fabricRef.current;
    if (!canvas) return null;
    const objs = canvas.getObjects();
    const baseIndex = baseImageRef.current ? objs.indexOf(baseImageRef.current) : -1;
    return {
      data: canvas.toJSON(),
      baseIndex,
      width: canvasSizeRef.current.width,
      height: canvasSizeRef.current.height,
      bg: typeof canvas.backgroundColor === "string" ? canvas.backgroundColor : bgColorRef.current,
    };
  }, []);

  const saveDraftNow = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas || pendingDraftRef.current) return;
    const objs = canvas.getObjects();
    const draft: DraftData = {
      v: 1,
      savedAt: Date.now(),
      canvasJson: canvas.toJSON(),
      baseIndex: baseImageRef.current ? objs.indexOf(baseImageRef.current) : -1,
      width: canvasSizeRef.current.width,
      height: canvasSizeRef.current.height,
      sizePreset: sizePresetRef.current,
      bgColor: bgColorRef.current,
      caption: captionRef.current,
      docName: docNameRef.current,
    };
    try {
      window.localStorage.setItem(draftKey, JSON.stringify(draft));
      setDraftStatus(
        `Draft saved ${new Date(draft.savedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
      );
    } catch {
      setDraftStatus("Draft couldn't be saved (storage full)");
    }
  }, [draftKey]);

  const scheduleDraftSave = useCallback(() => {
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    draftTimerRef.current = setTimeout(() => saveDraftNow(), 800);
  }, [saveDraftNow]);

  const pushHistory = useCallback(() => {
    const entry = makeEntry();
    if (!entry) return;
    const { stack, index } = historyRef.current;
    const current = stack[index];
    if (current && JSON.stringify(current.data) === JSON.stringify(entry.data) &&
        current.width === entry.width && current.height === entry.height && current.bg === entry.bg) return;
    const nextStack = [...stack.slice(0, index + 1), entry].slice(-80);
    historyRef.current = { stack: nextStack, index: nextStack.length - 1 };
    syncHistoryButtons();
    scheduleDraftSave();
  }, [makeEntry, syncHistoryButtons, scheduleDraftSave]);

  const resetHistory = useCallback(() => {
    const entry = makeEntry();
    if (!entry) return;
    historyRef.current = { stack: [entry], index: 0 };
    syncHistoryButtons();
  }, [makeEntry, syncHistoryButtons]);

  const applyHistoryEntry = useCallback(
    async (entry: HistoryEntry) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      suppressHistoryRef.current = true;
      canvas.discardActiveObject();
      await canvas.loadFromJSON(entry.data as never);
      const objs = canvas.getObjects();
      baseImageRef.current =
        entry.baseIndex >= 0 && objs[entry.baseIndex]?.type === "image"
          ? objs[entry.baseIndex]
          : (objs.find((o) => o.type === "image") ?? null);
      canvas.backgroundColor = entry.bg;
      bgColorRef.current = entry.bg;
      setBgColorState(entry.bg);
      canvasSizeRef.current = { width: entry.width, height: entry.height };
      setCanvasSize({ width: entry.width, height: entry.height });
      setCustomW(entry.width);
      setCustomH(entry.height);
      suppressHistoryRef.current = false;
      applyStageSize();
      canvas.requestRenderAll();
      scheduleDraftSave();
    },
    [applyStageSize, scheduleDraftSave],
  );

  const applyHistory = useCallback(
    async (direction: 1 | -1) => {
      const nextIndex = historyRef.current.index + direction;
      const entry = historyRef.current.stack[nextIndex];
      if (!entry) return;
      historyRef.current = { ...historyRef.current, index: nextIndex };
      await applyHistoryEntry(entry);
      syncHistoryButtons();
      setSelKind(null);
    },
    [applyHistoryEntry, syncHistoryButtons],
  );

  /* ------------------------------ selection ------------------------------ */

  const layerLabel = useCallback((obj: FabricObject): { label: string; detail: string } => {
    const custom = nameMapRef.current.get(obj);
    if (isTextObject(obj)) {
      const text = ((obj as unknown as IText).text ?? "").replace(/\s+/g, " ").trim();
      return { label: custom ?? (text ? text.slice(0, 28) : "Text"), detail: "Text" };
    }
    if (obj.type === "image") {
      return { label: custom ?? (obj === baseImageRef.current ? "Background image" : "Image"), detail: "Image" };
    }
    return { label: custom ?? `${obj.type.charAt(0).toUpperCase()}${obj.type.slice(1)}`, detail: kindOf(obj) === "shape" ? "Shape" : "Object" };
  }, []);

  const refreshLayers = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const active = canvas.getActiveObject() ?? null;
    const activeSet = new Set<FabricObject>();
    if (active) {
      activeSet.add(active);
      if (active.type === "activeSelection") {
        (active as unknown as { getObjects: () => FabricObject[] }).getObjects().forEach((o) => activeSet.add(o));
      }
    }
    const infos = canvas.getObjects().slice().reverse().map((obj) => {
      if (!idMapRef.current.has(obj)) {
        idCounterRef.current += 1;
        idMapRef.current.set(obj, `layer-${idCounterRef.current}`);
      }
      const { label, detail } = layerLabel(obj);
      return {
        id: idMapRef.current.get(obj) as string,
        obj,
        label,
        detail,
        visible: obj.visible !== false,
        locked: obj.lockMovementX === true && obj.evented === false,
        isBase: obj === baseImageRef.current,
        isActive: activeSet.has(obj),
      };
    });
    setLayers(infos);
  }, [layerLabel]);

  const refreshSelection = useCallback(() => {
    const canvas = fabricRef.current;
    const active = canvas?.getActiveObject() ?? null;
    if (!active) {
      setSelKind(null);
      setMultiCount(0);
      setIsBaseSelected(false);
      refreshLayers();
      return;
    }
    const kind = kindOf(active);
    setSelKind(kind);
    setIsBaseSelected(active === baseImageRef.current);
    if (kind === "multi") {
      setMultiCount((active as unknown as { getObjects: () => FabricObject[] }).getObjects().length);
      setObjProps((prev) => ({ ...prev, opacity: active.opacity ?? 1, angle: 0, left: active.left ?? 0, top: active.top ?? 0 }));
      refreshLayers();
      return;
    }
    setMultiCount(0);
    setObjProps({
      opacity: active.opacity ?? 1,
      angle: numberOr(active.angle, 0),
      left: numberOr(active.left, 0),
      top: numberOr(active.top, 0),
      scalePct: Math.round((active.scaleX ?? 1) * 100),
      flipX: active.flipX === true,
      flipY: active.flipY === true,
      fill: toHexColor(active.fill, "#111111"),
      stroke: toHexColor((active as unknown as { stroke?: unknown }).stroke, "#000000"),
      strokeWidth: numberOr((active as unknown as { strokeWidth?: unknown }).strokeWidth, 0),
    });
    if (kind === "text") {
      const t = active as unknown as IText;
      setTextProps({
        text: t.text ?? "",
        fontFamily: typeof t.fontFamily === "string" && t.fontFamily ? t.fontFamily : FONT_OPTIONS[0].value,
        fontSize: numberOr(t.fontSize, 48),
        bold: t.fontWeight === "bold" || (typeof t.fontWeight === "number" && t.fontWeight >= 700),
        italic: t.fontStyle === "italic" || t.fontStyle === "oblique",
        fill: toHexColor(t.fill, "#ffffff"),
        stroke: toHexColor(t.stroke, "#000000"),
        strokeWidth: numberOr(t.strokeWidth, 0),
        textAlign: (["left", "center", "right", "justify"].includes(t.textAlign ?? "") ? t.textAlign : "center") as TextSel["textAlign"],
        lineHeight: numberOr(t.lineHeight, 1.1),
        charSpacing: numberOr(t.charSpacing, 0),
        textBackgroundColor: typeof t.textBackgroundColor === "string" ? t.textBackgroundColor : "",
        shadow: !!t.shadow,
        boxWidth: numberOr(t.width, canvasSizeRef.current.width * 0.8),
      });
    }
    if (kind === "image") {
      const img = active as FabricImage;
      const orig = typeof img.getOriginalSize === "function" ? img.getOriginalSize() : { width: img.width ?? 0, height: img.height ?? 0 };
      const ow = orig.width || img.width || 1;
      const oh = orig.height || img.height || 1;
      const cx = numberOr(img.cropX, 0);
      const cy = numberOr(img.cropY, 0);
      const w = numberOr(img.width, ow);
      const h = numberOr(img.height, oh);
      setCrop({
        left: Math.round((cx / ow) * 1000) / 10,
        top: Math.round((cy / oh) * 1000) / 10,
        right: Math.round(((ow - cx - w) / ow) * 1000) / 10,
        bottom: Math.round(((oh - cy - h) / oh) * 1000) / 10,
      });
    }
    refreshLayers();
  }, [refreshLayers]);

  /* --------------------------- canvas setup --------------------------- */

  const loadImageUrl = useCallback(
    async (url: string) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      setNotice(null);
      setLoadError(null);
      let image: FabricImage;
      try {
        image = await FabricImage.fromURL(url, { crossOrigin: "anonymous" });
      } catch {
        setLoadError(
          new ApiError("Could not load that image. The host may block cross-origin use; download it and upload the file instead."),
        );
        return;
      }
      const canvasW = canvasSizeRef.current.width;
      const canvasH = canvasSizeRef.current.height;
      const natW = image.width || canvasW;
      const natH = image.height || canvasH;
      const fit = Math.min((canvasW * 0.92) / natW, (canvasH * 0.92) / natH);
      image.set({
        left: (canvasW - natW * fit) / 2,
        top: (canvasH - natH * fit) / 2,
        scaleX: fit,
        scaleY: fit,
      });
      suppressHistoryRef.current = true;
      if (baseImageRef.current) canvas.remove(baseImageRef.current);
      canvas.add(image);
      canvas.sendObjectBackwards(image);
      baseImageRef.current = image;
      canvas.setActiveObject(image);
      canvas.requestRenderAll();
      suppressHistoryRef.current = false;
      refreshSelection();
      pushHistory();
    },
    [pushHistory, refreshSelection],
  );

  const addImageUrl = useCallback(
    async (url: string, name?: string) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      let image: FabricImage;
      try {
        image = await FabricImage.fromURL(url, { crossOrigin: "anonymous" });
      } catch {
        setLoadError(new ApiError("Could not load that image onto the canvas."));
        return;
      }
      const { width: W, height: H } = canvasSizeRef.current;
      const natW = image.width || W;
      const natH = image.height || H;
      const fit = Math.min((W * 0.6) / natW, (H * 0.6) / natH, 1);
      image.set({
        left: (W - natW * fit) / 2,
        top: (H - natH * fit) / 2,
        scaleX: fit,
        scaleY: fit,
        originX: "left",
        originY: "top",
      });
      if (name) nameMapRef.current.set(image, name);
      canvas.add(image);
      canvas.setActiveObject(image);
      canvas.requestRenderAll();
      refreshSelection();
    },
    [refreshSelection],
  );

  useEffect(() => {
    if (!canvasElRef.current || fabricRef.current) return;
    const canvas = new Canvas(canvasElRef.current, {
      width: 800,
      height: 800,
      backgroundColor: "#ffffff",
      preserveObjectStacking: true,
    });
    fabricRef.current = canvas;

    // Preload meme fonts (incl. Devanagari) so canvas text measures correctly.
    for (const font of FONT_OPTIONS) {
      try {
        void document.fonts.load(`700 40px ${font.value}`);
        void document.fonts.load(`400 40px ${font.value}`);
        void document.fonts.load(`italic 700 40px ${font.value}`);
      } catch {
        /* font loading is best-effort; system fallback applies */
      }
    }

    canvas.on("selection:created", refreshSelection);
    canvas.on("selection:updated", refreshSelection);
    canvas.on("selection:cleared", refreshSelection);
    const onChange = () => {
      if (!suppressHistoryRef.current) pushHistory();
      refreshSelection();
    };
    canvas.on("object:added", onChange);
    canvas.on("object:removed", onChange);
    canvas.on("object:modified", onChange);

    // Snap-to-centre + alignment guides (HTML overlay, never exported).
    canvas.on("object:moving", (e) => {
      const target = e.target;
      if (!target) return;
      const vp = viewportRef.current;
      const { width: W, height: H } = canvasSizeRef.current;
      const tol = 8 / Math.max(vp.z, 0.05);
      const center = target.getCenterPoint();
      const candX = [W / 2];
      const candY = [H / 2];
      for (const other of canvas.getObjects()) {
        if (other === target) continue;
        const c = other.getCenterPoint();
        candX.push(c.x);
        candY.push(c.y);
      }
      let guideX: number | null = null;
      let guideY: number | null = null;
      for (const cx of candX) {
        const dx = cx - center.x;
        if (Math.abs(dx) <= tol) {
          target.left = (target.left ?? 0) + dx;
          guideX = cx * vp.z + vp.x;
          break;
        }
      }
      for (const cy of candY) {
        const dy = cy - center.y;
        if (Math.abs(dy) <= tol) {
          target.top = (target.top ?? 0) + dy;
          guideY = cy * vp.z + vp.y;
          break;
        }
      }
      if (guideX !== null || guideY !== null) target.setCoords();
      setGuides({ x: guideX, y: guideY });
    });
    canvas.on("object:modified", () => setGuides({ x: null, y: null }));

    // Pan with drag while pan tool / space is held; wheel pans, Ctrl+wheel zooms to cursor.
    canvas.on("mouse:down", (opt) => {
      if (panModeRef.current || spacePanRef.current) {
        const ev = opt.e as MouseEvent;
        panRef.current = { active: true, lastX: ev.clientX, lastY: ev.clientY };
        canvas.defaultCursor = "grabbing";
      }
    });
    canvas.on("mouse:move", (opt) => {
      if (!panRef.current.active) return;
      const ev = opt.e as MouseEvent;
      const vp = viewportRef.current;
      vp.x += ev.clientX - panRef.current.lastX;
      vp.y += ev.clientY - panRef.current.lastY;
      panRef.current.lastX = ev.clientX;
      panRef.current.lastY = ev.clientY;
      vp.mode = "custom";
      commitViewport();
    });
    const endPan = () => {
      if (panRef.current.active) {
        panRef.current.active = false;
        canvas.defaultCursor = panModeRef.current || spacePanRef.current ? "grab" : "default";
      }
    };
    canvas.on("mouse:up", endPan);
    canvas.on("mouse:wheel", (opt) => {
      const ev = opt.e as WheelEvent & { deltaX: number; deltaY: number };
      ev.preventDefault();
      ev.stopPropagation();
      const vp = viewportRef.current;
      vp.mode = "custom";
      if (ev.ctrlKey || ev.metaKey) {
        const stage = stageRef.current;
        const rect = stage?.getBoundingClientRect();
        const mx = rect ? ev.clientX - rect.left : vp.cw / 2;
        const my = rect ? ev.clientY - rect.top : vp.ch / 2;
        const z2 = Math.min(4, Math.max(0.05, vp.z * Math.exp(-ev.deltaY * 0.0015)));
        const sceneX = (mx - vp.x) / vp.z;
        const sceneY = (my - vp.y) / vp.z;
        vp.x = mx - sceneX * z2;
        vp.y = my - sceneY * z2;
        vp.z = z2;
        commitViewport();
      } else {
        vp.x -= ev.deltaX;
        vp.y -= ev.deltaY;
        commitViewport();
      }
    });

    setReady(true);

    // Initial image: template (from /templates) or the post being edited.
    let cancelled = false;
    (async () => {
      try {
        if (templateId) {
          const { template } = await templatesApi.getById(templateId);
          if (!cancelled) await loadImageUrl(template.imageUrl);
        } else if (postId) {
          const { post } = await postsApi.getById(postId);
          if (cancelled) return;
          setCaptionState(post.content ?? "");
          captionRef.current = post.content ?? "";
          setEditingAuthorId(post.author.id);
          if (post.imageUrl) await loadImageUrl(post.imageUrl);
        } else if (imageUrl) {
          if (imageName) {
            setDocName(imageName);
            docNameRef.current = imageName;
          }
          await loadImageUrl(imageUrl);
        }
      } catch (err) {
        if (!cancelled && !isCancellation(err)) {
          setLoadError(err instanceof ApiError ? err : new ApiError("Failed to load the starting image"));
        }
      } finally {
        if (!cancelled) {
          resetHistory();
          // Offer draft recovery only when the saved draft actually differs.
          try {
            const raw = window.localStorage.getItem(draftKey);
            if (raw) {
              const draft = JSON.parse(raw) as DraftData;
              const current = JSON.stringify(canvas.toJSON());
              if (draft?.v === 1 && JSON.stringify(draft.canvasJson) !== current) {
                pendingDraftRef.current = draft;
                setPendingDraft(draft);
              }
            }
          } catch {
            /* unreadable draft is ignored */
          }
        }
      }
    })();

    return () => {
      cancelled = true;
      canvas.dispose();
      fabricRef.current = null;
    };
    // Canvas is created once; template/post loading runs on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* -------------------------------- actions -------------------------------- */

  const activeObject = useCallback(() => fabricRef.current?.getActiveObject() ?? null, []);

  const addTextFromPreset = useCallback(
    async (preset: TextPreset) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const active = canvas.getActiveObject();
      const style = preset.style;
      const fabricStyle = {
        fontFamily: style.fontFamily,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        fontStyle: style.fontStyle,
        fill: style.fill,
        stroke: style.strokeWidth > 0 ? style.stroke : undefined,
        strokeWidth: style.strokeWidth,
        textAlign: style.textAlign,
        lineHeight: style.lineHeight,
        charSpacing: style.charSpacing,
        textBackgroundColor: style.textBackgroundColor,
      };
      if (active && isTextObject(active)) {
        setProps(active, fabricStyle);
        canvas.requestRenderAll();
        refreshSelection();
        pushHistory();
        return;
      }
      try {
        await document.fonts.load(`${style.fontWeight === "bold" ? "700" : "400"} 40px ${style.fontFamily}`);
      } catch {
        /* best-effort */
      }
      const { width: W, height: H } = canvasSizeRef.current;
      const text = new Textbox(style.sampleHindi ?? style.sample, {
        ...fabricStyle,
        left: W / 2,
        top: preset.position === "top" ? 36 : preset.position === "bottom" ? H - 120 : H / 2,
        originX: "center",
        originY: preset.position === "center" ? "center" : "top",
        width: Math.round(W * 0.82),
      });
      canvas.add(text);
      canvas.setActiveObject(text);
      canvas.requestRenderAll();
      refreshSelection();
    },
    [refreshSelection, pushHistory],
  );

  const updateActiveText = useCallback(
    (patch: Partial<TextSel>) => {
      const canvas = fabricRef.current;
      const active = canvas?.getActiveObject();
      if (!active || !canvas || !isTextObject(active)) return;
      const t = active as unknown as IText & Record<string, unknown>;
      const next: Record<string, unknown> = {};
      if (patch.text !== undefined) next.text = patch.text;
      if (patch.fontFamily !== undefined) next.fontFamily = patch.fontFamily;
      if (patch.fontSize !== undefined) next.fontSize = patch.fontSize;
      if (patch.bold !== undefined) next.fontWeight = patch.bold ? "bold" : "normal";
      if (patch.italic !== undefined) next.fontStyle = patch.italic ? "italic" : "normal";
      if (patch.fill !== undefined) next.fill = patch.fill;
      if (patch.strokeWidth !== undefined || patch.stroke !== undefined) {
        const w = patch.strokeWidth ?? (typeof t.strokeWidth === "number" ? t.strokeWidth : 0);
        const c = patch.stroke ?? (typeof t.stroke === "string" && t.stroke ? t.stroke : "#000000");
        next.strokeWidth = w;
        next.stroke = w > 0 ? c : undefined;
      }
      if (patch.textAlign !== undefined) next.textAlign = patch.textAlign;
      if (patch.lineHeight !== undefined) next.lineHeight = patch.lineHeight;
      if (patch.charSpacing !== undefined) next.charSpacing = patch.charSpacing;
      if (patch.textBackgroundColor !== undefined) next.textBackgroundColor = patch.textBackgroundColor;
      if (patch.boxWidth !== undefined) next.width = patch.boxWidth;
      setProps(active, next);
      if (patch.shadow !== undefined) {
        (t as unknown as { shadow: Shadow | null }).shadow = patch.shadow
          ? new Shadow({ color: "rgba(0,0,0,0.45)", blur: 6, offsetX: 3, offsetY: 3 })
          : null;
        active.dirty = true;
      }
      if (patch.boxWidth !== undefined) {
        (active as IText).initDimensions?.();
        active.setCoords();
      }
      canvas.requestRenderAll();
      setTextProps((prev) => ({ ...prev, ...patch }));
    },
    [],
  );

  const updateActiveObject = useCallback((patch: Partial<ObjSel>) => {
    const canvas = fabricRef.current;
    const active = canvas?.getActiveObject();
    if (!active || !canvas) return;
    const next: Record<string, unknown> = {};
    if (patch.opacity !== undefined) next.opacity = patch.opacity;
    if (patch.angle !== undefined) next.angle = patch.angle;
    if (patch.left !== undefined) next.left = patch.left;
    if (patch.top !== undefined) next.top = patch.top;
    if (patch.flipX !== undefined) next.flipX = patch.flipX;
    if (patch.flipY !== undefined) next.flipY = patch.flipY;
    if (patch.fill !== undefined) next.fill = patch.fill;
    if (patch.stroke !== undefined || patch.strokeWidth !== undefined) {
      const w = patch.strokeWidth ?? objProps.strokeWidth;
      const c = patch.stroke ?? objProps.stroke;
      next.strokeWidth = w;
      next.stroke = w > 0 ? c : undefined;
    }
    if (patch.scalePct !== undefined) {
      const ratio = patch.scalePct / Math.max(objProps.scalePct, 1);
      next.scaleX = (active.scaleX ?? 1) * ratio;
      next.scaleY = (active.scaleY ?? 1) * ratio;
    }
    setProps(active, next);
    active.setCoords();
    canvas.requestRenderAll();
    setObjProps((prev) => ({ ...prev, ...patch }));
  }, [objProps.scalePct, objProps.stroke, objProps.strokeWidth]);

  const deleteActive = useCallback(() => {
    const canvas = fabricRef.current;
    const active = canvas?.getActiveObject();
    if (!canvas || !active) return;
    if (kindOf(active) === "multi") {
      const objs = (active as unknown as { getObjects: () => FabricObject[] }).getObjects().slice();
      let removed = false;
      for (const o of objs) {
        if (o === baseImageRef.current) continue;
        canvas.remove(o);
        removed = true;
      }
      if (!removed) setNotice("The base image can't be deleted.");
      canvas.discardActiveObject();
      canvas.requestRenderAll();
      refreshSelection();
      return;
    }
    if (active === baseImageRef.current) {
      setNotice("The base image can't be deleted — upload or choose another image to replace it.");
      return;
    }
    canvas.remove(active);
    canvas.discardActiveObject();
    canvas.requestRenderAll();
    refreshSelection();
  }, [refreshSelection]);

  const duplicateObject = useCallback(
    async (source?: FabricObject) => {
      const canvas = fabricRef.current;
      const active = source ?? canvas?.getActiveObject();
      if (!canvas || !active) return;
      const cloned = await active.clone();
      cloned.set({ left: (cloned.left ?? 0) + 24, top: (cloned.top ?? 0) + 24 });
      const srcName = nameMapRef.current.get(active);
      if (srcName) nameMapRef.current.set(cloned, `${srcName} copy`);
      canvas.add(cloned);
      canvas.setActiveObject(cloned);
      canvas.requestRenderAll();
      refreshSelection();
    },
    [refreshSelection],
  );

  const copyActive = useCallback(async () => {
    const active = activeObject();
    if (!active || !fabricRef.current) return;
    clipboardRef.current = await active.clone();
  }, [activeObject]);

  const pasteClipboard = useCallback(async () => {
    const canvas = fabricRef.current;
    if (!canvas || !clipboardRef.current) return;
    const cloned = await clipboardRef.current.clone();
    cloned.set({ left: (cloned.left ?? 0) + 32, top: (cloned.top ?? 0) + 32 });
    canvas.add(cloned);
    canvas.setActiveObject(cloned);
    canvas.requestRenderAll();
    refreshSelection();
  }, [refreshSelection]);

  const moveLayerStep = useCallback(
    (direction: "forward" | "backward" | "front" | "back") => {
      const canvas = fabricRef.current;
      const active = canvas?.getActiveObject();
      if (!canvas || !active || kindOf(active) === "multi") return;
      if (direction === "forward") canvas.bringObjectForward(active);
      else if (direction === "backward") canvas.sendObjectBackwards(active);
      else if (direction === "front") canvas.bringObjectToFront(active);
      else canvas.moveObjectTo(active, 0);
      canvas.requestRenderAll();
      refreshLayers();
      pushHistory();
    },
    [pushHistory, refreshLayers],
  );

  const moveObjectToCanvasIndex = useCallback(
    (obj: FabricObject, canvasIndex: number) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const clamped = Math.max(0, Math.min(canvas.getObjects().length - 1, canvasIndex));
      canvas.moveObjectTo(obj, clamped);
      canvas.requestRenderAll();
      refreshLayers();
      pushHistory();
    },
    [pushHistory, refreshLayers],
  );

  const alignActiveSelection = useCallback(
    (mode: "left" | "center" | "right" | "top" | "middle" | "bottom") => {
      const canvas = fabricRef.current;
      const active = canvas?.getActiveObject();
      if (!canvas || !active || kindOf(active) !== "multi") return;
      const objs = (active as unknown as { getObjects: () => FabricObject[] }).getObjects();
      const rects = objs.map((o) => o.getBoundingRect());
      const minX = Math.min(...rects.map((r) => r.left));
      const maxX = Math.max(...rects.map((r) => r.left + r.width));
      const minY = Math.min(...rects.map((r) => r.top));
      const maxY = Math.max(...rects.map((r) => r.top + r.height));
      objs.forEach((o, i) => {
        const r = rects[i];
        let dx = 0;
        let dy = 0;
        if (mode === "left") dx = minX - r.left;
        else if (mode === "right") dx = maxX - (r.left + r.width);
        else if (mode === "center") dx = (minX + maxX) / 2 - (r.left + r.width / 2);
        else if (mode === "top") dy = minY - r.top;
        else if (mode === "bottom") dy = maxY - (r.top + r.height);
        else dy = (minY + maxY) / 2 - (r.top + r.height / 2);
        if (dx || dy) {
          o.left = (o.left ?? 0) + dx;
          o.top = (o.top ?? 0) + dy;
          o.setCoords();
          o.dirty = true;
        }
      });
      canvas.requestRenderAll();
      pushHistory();
    },
    [pushHistory],
  );

  const applyCrop = useCallback(
    (patch: Partial<CropSel>, commit = false) => {
      const canvas = fabricRef.current;
      const active = canvas?.getActiveObject();
      if (!canvas || !active || active.type !== "image") return;
      const img = active as FabricImage;
      const orig = typeof img.getOriginalSize === "function" ? img.getOriginalSize() : { width: img.width ?? 0, height: img.height ?? 0 };
      const ow = orig.width || img.width || 1;
      const oh = orig.height || img.height || 1;
      const next = { ...crop, ...patch };
      const clampPct = (v: number) => Math.min(90, Math.max(0, v));
      next.left = clampPct(next.left);
      next.top = clampPct(next.top);
      next.right = clampPct(next.right);
      next.bottom = clampPct(next.bottom);
      if (next.left + next.right > 90) next.right = Math.max(0, 90 - next.left);
      if (next.top + next.bottom > 90) next.bottom = Math.max(0, 90 - next.top);
      const oldW = img.width || ow;
      const oldH = img.height || oh;
      const newW = Math.max(1, Math.round(ow * (1 - (next.left + next.right) / 100)));
      const newH = Math.max(1, Math.round(oh * (1 - (next.top + next.bottom) / 100)));
      img.set({
        cropX: Math.round((ow * next.left) / 100),
        cropY: Math.round((oh * next.top) / 100),
        width: newW,
        height: newH,
        scaleX: (img.scaleX ?? 1) * (oldW / newW),
        scaleY: (img.scaleY ?? 1) * (oldH / newH),
      });
      img.dirty = true;
      canvas.requestRenderAll();
      setCrop(next);
      if (commit) pushHistory();
    },
    [crop, pushHistory],
  );

  const resetCrop = useCallback(() => {
    const canvas = fabricRef.current;
    const active = canvas?.getActiveObject();
    if (!canvas || !active || active.type !== "image") return;
    const img = active as FabricImage;
    const orig = typeof img.getOriginalSize === "function" ? img.getOriginalSize() : null;
    if (!orig) return;
    const oldW = img.width || orig.width;
    const oldH = img.height || orig.height;
    img.set({
      cropX: 0,
      cropY: 0,
      width: orig.width,
      height: orig.height,
      scaleX: (img.scaleX ?? 1) * (oldW / orig.width),
      scaleY: (img.scaleY ?? 1) * (oldH / orig.height),
    });
    img.dirty = true;
    canvas.requestRenderAll();
    setCrop({ left: 0, top: 0, right: 0, bottom: 0 });
    pushHistory();
    refreshSelection();
  }, [pushHistory, refreshSelection]);

  const setAsBaseImage = useCallback(
    (target?: FabricObject) => {
      const canvas = fabricRef.current;
      const img = target ?? canvas?.getActiveObject();
      if (!canvas || !img || img.type !== "image" || img === baseImageRef.current) return;
      suppressHistoryRef.current = true;
      if (baseImageRef.current && baseImageRef.current !== img) canvas.remove(baseImageRef.current);
      baseImageRef.current = img;
      canvas.moveObjectTo(img, 0);
      canvas.setActiveObject(img);
      canvas.requestRenderAll();
      suppressHistoryRef.current = false;
      refreshSelection();
      pushHistory();
    },
    [pushHistory, refreshSelection],
  );

  const addShape = useCallback(
    (shape: "rect" | "circle" | "triangle" | "star") => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const { width: W, height: H } = canvasSizeRef.current;
      const common = { left: W / 2, top: H / 2, originX: "center" as const, originY: "center" as const, fill: "#111111" };
      let obj: FabricObject;
      if (shape === "rect") obj = new Rect({ ...common, width: 160, height: 120, rx: 8, ry: 8 });
      else if (shape === "circle") obj = new Circle({ ...common, radius: 70 });
      else if (shape === "triangle") obj = new Triangle({ ...common, width: 150, height: 130 });
      else obj = new Polygon(starPoints(85, 38, 5), { ...common, fill: "#f97316" });
      canvas.add(obj);
      canvas.setActiveObject(obj);
      canvas.requestRenderAll();
      refreshSelection();
    },
    [refreshSelection],
  );

  const addSticker = useCallback(
    (glyph: string) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const { width: W, height: H } = canvasSizeRef.current;
      const text = new IText(glyph, {
        left: W / 2,
        top: H / 2,
        originX: "center",
        originY: "center",
        fontSize: 84,
        fontFamily: "'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif",
        fill: "#111111",
      });
      nameMapRef.current.set(text, `Sticker ${glyph}`);
      canvas.add(text);
      canvas.setActiveObject(text);
      canvas.requestRenderAll();
      refreshSelection();
    },
    [refreshSelection],
  );

  const clearCanvas = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    suppressHistoryRef.current = true;
    for (const obj of canvas.getObjects().slice()) {
      if (obj !== baseImageRef.current) canvas.remove(obj);
    }
    canvas.discardActiveObject();
    canvas.requestRenderAll();
    suppressHistoryRef.current = false;
    setClearConfirmOpen(false);
    refreshSelection();
    pushHistory();
  }, [pushHistory, refreshSelection]);

  const applySize = useCallback(
    (w: number, h: number, presetId?: string) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const clamp = (v: number, fallback: number) =>
        Math.min(2000, Math.max(200, Math.round(Number.isFinite(v) && v > 0 ? v : fallback)));
      const width = clamp(w, 800);
      const height = clamp(h, 800);
      canvasSizeRef.current = { width, height };
      setCanvasSize({ width, height });
      setCustomW(width);
      setCustomH(height);
      setSizePresetState(presetId ?? "custom");
      sizePresetRef.current = presetId ?? "custom";
      viewportRef.current.mode = "fit";
      applyStageSize();
      canvas.requestRenderAll();
      pushHistory();
    },
    [applyStageSize, pushHistory],
  );

  const applyBgColor = useCallback(
    (color: string, commit = false) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      setBgColorState(color);
      bgColorRef.current = color;
      canvas.backgroundColor = color;
      canvas.requestRenderAll();
      if (commit) pushHistory();
      else scheduleDraftSave();
    },
    [pushHistory, scheduleDraftSave],
  );

  const ensureFontsLoaded = useCallback(async () => {
    try {
      await Promise.all(
        FONT_OPTIONS.map((f) =>
          Promise.all([400, 700].map((w) => document.fonts.load(`${w} 40px ${f.value}`))),
        ),
      );
    } catch {
      /* best-effort */
    }
  }, []);

  /** Export at logical size, ignoring the current viewport zoom/pan. */
  const exportPng = useCallback(
    async (download: boolean): Promise<string | null> => {
      const canvas = fabricRef.current;
      if (!canvas) return null;
      await ensureFontsLoaded();
      const { width: W, height: H } = canvasSizeRef.current;
      const vp = viewportRef.current;
      const prevVpt = canvas.viewportTransform.slice() as [number, number, number, number, number, number];
      canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
      canvas.setDimensions({ width: W, height: H });
      const dataUrl = canvas.toDataURL({ format: "png", multiplier: 1 });
      canvas.setDimensions({ width: vp.cw || W, height: vp.ch || H });
      canvas.setViewportTransform(prevVpt);
      canvas.requestRenderAll();
      if (!dataUrl.startsWith("data:image/png")) return null;
      if (download) {
        const a = document.createElement("a");
        a.href = dataUrl;
        a.download = "meme.png";
        a.click();
      }
      return dataUrl;
    },
    [ensureFontsLoaded],
  );

  const publish = useCallback(async () => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    setNotice(null);
    setLoadError(null);
    if (!baseImageRef.current) {
      setNotice("Add an image or pick a template before publishing.");
      return;
    }
    if (caption.length > 2000) {
      setNotice("Caption must be at most 2000 characters.");
      return;
    }
    const dataUrl = await exportPng(false);
    if (!dataUrl) return;
    const file = dataUrlToFile(dataUrl, "meme.png");
    try {
      const post = postId
        ? (await update(postId, { type: "MEME", content: caption, image: file })).id
        : (await create({ type: "MEME", content: caption, image: file })).id;
      setPublishedPostId(post);
      try {
        window.localStorage.removeItem(draftKey);
      } catch {
        /* best-effort */
      }
      setDraftStatus("");
      pendingDraftRef.current = null;
      setPendingDraft(null);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err : new ApiError("Publishing failed"));
    }
  }, [caption, create, draftKey, exportPng, postId, update]);

  /* --------------------------- uploads/templates --------------------------- */

  const rememberUpload = useCallback((url: string, name: string) => {
    setUploads((prev) => {
      if (prev.some((u) => u.url === url)) return prev;
      return [{ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, url, name }, ...prev].slice(0, 24);
    });
  }, []);

  const onUploadFile = useCallback(
    (file: File, asBase: boolean) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== "string") return;
        rememberUpload(reader.result, file.name);
        if (asBase) void loadImageUrl(reader.result);
        else void addImageUrl(reader.result, file.name.replace(/\.[^.]+$/, ""));
      };
      reader.readAsDataURL(file);
    },
    [addImageUrl, loadImageUrl, rememberUpload],
  );

  const onUploadInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    onUploadFile(file, replaceBaseOnUploadRef.current);
    replaceBaseOnUploadRef.current = false;
  };

  const onStageDrop = (event: React.DragEvent) => {
    event.preventDefault();
    const file = event.dataTransfer.files?.[0];
    if (file && file.type.startsWith("image/")) onUploadFile(file, false);
  };

  const onApplyTemplate = useCallback(
    (t: SavedTemplateRef) => {
      setRecents((prev) => {
        const next = [t, ...prev.filter((p) => p.id !== t.id)].slice(0, 24);
        writeSavedTemplates(RECENT_KEY, next);
        return next;
      });
      rememberUpload(t.imageUrl, t.name);
      void loadImageUrl(t.imageUrl);
    },
    [loadImageUrl, rememberUpload],
  );

  const toggleFavorite = useCallback((t: SavedTemplateRef) => {
    setFavorites((prev) => {
      const exists = prev.some((f) => f.id === t.id);
      const next = exists ? prev.filter((f) => f.id !== t.id) : [t, ...prev];
      writeSavedTemplates(FAVORITES_KEY, next);
      return next;
    });
  }, []);

  const resetTplFilters = useCallback(() => {
    setTplPage(1);
    setTplAccumulated([]);
  }, []);

  /* ------------------------------- draft flow ------------------------------- */

  const restoreDraft = useCallback(async () => {
    const canvas = fabricRef.current;
    const draft = pendingDraft;
    if (!canvas || !draft) return;
    suppressHistoryRef.current = true;
    canvas.discardActiveObject();
    await canvas.loadFromJSON(draft.canvasJson as never);
    const objs = canvas.getObjects();
    baseImageRef.current =
      draft.baseIndex >= 0 && objs[draft.baseIndex]?.type === "image"
        ? objs[draft.baseIndex]
        : (objs.find((o) => o.type === "image") ?? null);
    canvas.backgroundColor = draft.bgColor;
    setBgColorState(draft.bgColor);
    bgColorRef.current = draft.bgColor;
    canvasSizeRef.current = { width: draft.width, height: draft.height };
    setCanvasSize({ width: draft.width, height: draft.height });
    setCustomW(draft.width);
    setCustomH(draft.height);
    setSizePresetState(draft.sizePreset);
    sizePresetRef.current = draft.sizePreset;
    setCaptionState(draft.caption);
    captionRef.current = draft.caption;
    setDocName(draft.docName);
    docNameRef.current = draft.docName;
    suppressHistoryRef.current = false;
    applyStageSize();
    canvas.requestRenderAll();
    pendingDraftRef.current = null;
    setPendingDraft(null);
    resetHistory();
    refreshSelection();
    setNotice("Draft restored. It will keep autosaving as you edit.");
  }, [applyStageSize, pendingDraft, resetHistory, refreshSelection]);

  const discardDraft = useCallback(() => {
    try {
      window.localStorage.removeItem(draftKey);
    } catch {
      /* best-effort */
    }
    pendingDraftRef.current = null;
    setPendingDraft(null);
    setDraftStatus("");
  }, [draftKey]);

  /* ------------------------------ keyboard ------------------------------ */

  const [spacePanState, setSpacePanState] = useState(false);

  const nudgeActive = useCallback(
    (dx: number, dy: number) => {
      const canvas = fabricRef.current;
      const active = canvas?.getActiveObject();
      if (!canvas || !active) return;
      active.left = (active.left ?? 0) + dx;
      active.top = (active.top ?? 0) + dy;
      active.setCoords();
      canvas.requestRenderAll();
      setObjProps((prev) => ({ ...prev, left: active.left ?? prev.left, top: active.top ?? prev.top }));
      if (nudgeTimerRef.current) clearTimeout(nudgeTimerRef.current);
      nudgeTimerRef.current = setTimeout(() => pushHistory(), 450);
    },
    [pushHistory],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName ?? "";
      const typing =
        tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable === true;
      if (typing) return;
      const active = fabricRef.current?.getActiveObject();
      const editingText = !!active && isTextObject(active) && (active as unknown as IText).isEditing === true;
      if (editingText) return;

      if (event.code === "Space") {
        if (!spacePanRef.current) {
          spacePanRef.current = true;
          setSpacePanState(true);
          event.preventDefault();
        }
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (mod && key === "z") {
        event.preventDefault();
        void applyHistory(event.shiftKey ? 1 : -1);
      } else if (mod && key === "y") {
        event.preventDefault();
        void applyHistory(1);
      } else if (mod && key === "s") {
        event.preventDefault();
        saveDraftNow();
        setNotice("Draft saved in this browser.");
      } else if (mod && key === "d") {
        event.preventDefault();
        void duplicateObject();
      } else if (mod && key === "c") {
        void copyActive();
      } else if (mod && key === "v") {
        void pasteClipboard();
      } else if (mod && (key === "=" || key === "+")) {
        event.preventDefault();
        zoomByFactor(1.25);
      } else if (mod && key === "-") {
        event.preventDefault();
        zoomByFactor(0.8);
      } else if (event.key === "Delete" || event.key === "Backspace") {
        deleteActive();
      } else if (event.key === "Escape") {
        setGuides({ x: null, y: null });
        if (panModeRef.current) setPanModeState(false);
        fabricRef.current?.discardActiveObject();
        fabricRef.current?.requestRenderAll();
      } else if (event.key === "?" ) {
        setShortcutsOpen(true);
      } else if (event.key === "0" && !mod) {
        fitView();
      } else if (event.key.startsWith("Arrow") && active) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        if (event.key === "ArrowLeft") nudgeActive(-step, 0);
        else if (event.key === "ArrowRight") nudgeActive(step, 0);
        else if (event.key === "ArrowUp") nudgeActive(0, -step);
        else nudgeActive(0, step);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") {
        spacePanRef.current = false;
        setSpacePanState(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [applyHistory, copyActive, deleteActive, duplicateObject, fitView, nudgeActive, pasteClipboard, saveDraftNow, zoomByFactor]);

  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas || !ready) return;
    const panning = panMode || spacePanState;
    canvas.selection = !panning;
    canvas.defaultCursor = panning ? "grab" : "default";
    canvas.hoverCursor = panning ? "grab" : "move";
    canvas.requestRenderAll();
  }, [panMode, spacePanState, ready]);

  const blocked = !!user && !!editingAuthorId && user.id !== editingAuthorId;

  /* ------------------------------- panels ------------------------------- */

  const openLeftPanel = (tab: PanelTab) => {
    setLeftTab((prev) => (prev === tab ? prev : tab));
    setLeftSheetOpen(true);
  };

  const openBackgrounds = useCallback(() => {
    setLeftTab("backgrounds");
    setLeftSheetOpen(true);
  }, []);

  const tplPillClass = (active: boolean) =>
    cn(
      "shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
      active
        ? "border-foreground bg-foreground text-background"
        : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
    );

  function renderTemplateGrid(list: SavedTemplateRef[], emptyText: string) {
    if (list.length === 0) return <p className="text-sm text-muted-foreground">{emptyText}</p>;
    return (
      <ul className="grid grid-cols-2 gap-2.5">
        {list.map((t) => {
          const isFav = favorites.some((f) => f.id === t.id);
          return (
            <li key={t.id} className="min-w-0">
              <div className="group relative overflow-hidden rounded-lg border border-border bg-muted focus-within:ring-3 focus-within:ring-ring/50">
                <button
                  type="button"
                  onClick={() => onApplyTemplate(t)}
                  className="block w-full focus-visible:outline-none"
                  aria-label={`Use template ${t.name} as background`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={t.imageUrl}
                    alt=""
                    loading="lazy"
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                    }}
                    className="aspect-[4/3] w-full object-cover transition-transform duration-200 group-hover:scale-105"
                  />
                </button>
                <button
                  type="button"
                  onClick={() => toggleFavorite(t)}
                  aria-label={isFav ? `Remove ${t.name} from favorites` : `Save ${t.name} to favorites`}
                  aria-pressed={isFav}
                  className={cn(
                    "absolute top-1.5 right-1.5 inline-flex size-7 items-center justify-center rounded-full border bg-card/95 shadow-sm transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
                    isFav ? "border-primary text-primary" : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Heart className={cn("size-3.5", isFav && "fill-current")} />
                </button>
              </div>
              <p className="mt-1 truncate text-xs font-medium" title={t.name}>{t.name}</p>
            </li>
          );
        })}
      </ul>
    );
  }

  function renderTemplatesPanel() {
    return (
      <div className="space-y-4">
        <div>
          <SectionTitle>Templates</SectionTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            Approved templates only. Applying one replaces the background image — your text stays, and undo brings it back.
          </p>
        </div>
        <Segmented
          label="View"
          value={tplView}
          onChange={(v) => {
            setTplView(v);
            resetTplFilters();
          }}
          options={[
            { value: "browse", label: "Browse" },
            { value: "recent", label: `Recent${recents.length ? ` (${recents.length})` : ""}` },
            { value: "favorites", label: `Favorites${favorites.length ? ` (${favorites.length})` : ""}` },
          ]}
        />
        {tplView === "browse" ? (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={tplSearchInput}
                onChange={(e) => setTplSearchInput(e.target.value)}
                placeholder="Search templates…"
                aria-label="Search templates"
                className="h-9 bg-background pl-9"
              />
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Template section">
              {TEMPLATE_SECTIONS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setTplSection(s.id);
                    resetTplFilters();
                  }}
                  className={tplPillClass(tplSection === s.id)}
                  aria-pressed={tplSection === s.id}
                >
                  {s.label}
                </button>
              ))}
            </div>
            {tplCategories.length > 0 ? (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Category filter">
                <button
                  type="button"
                  onClick={() => {
                    setTplCategory("");
                    resetTplFilters();
                  }}
                  className={tplPillClass(tplCategory === "")}
                  aria-pressed={tplCategory === ""}
                >
                  All categories
                </button>
                {tplCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setTplCategory(cat);
                      resetTplFilters();
                    }}
                    className={tplPillClass(tplCategory === cat)}
                    aria-pressed={tplCategory === cat}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            ) : null}
            {tplLoading && tplAccumulated.length === 0 ? (
              <div className="grid grid-cols-2 gap-2.5" aria-label="Loading templates">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="aspect-[4/3] rounded-lg" />
                ))}
              </div>
            ) : tplError ? (
              <div className="space-y-2">
                <p className="text-sm text-destructive">{tplError.message}</p>
                <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => void tplRefetch()}>
                  Retry
                </Button>
              </div>
            ) : tplAccumulated.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No templates found. Try a different search — or upload your own image under Uploads.
              </p>
            ) : (
              <>
                {renderTemplateGrid(
                  tplAccumulated.map((t) => ({ id: t.id, name: t.name, imageUrl: t.imageUrl })),
                  "",
                )}
                {tplAccumulated.map((t) =>
                  t.attribution ? (
                    <p key={`${t.id}-attr`} className="text-[11px] text-muted-foreground">
                      {t.name}: {t.attribution}
                    </p>
                  ) : null,
                )}
                {tplLoading ? <p className="text-xs text-muted-foreground">Loading…</p> : null}
                {tplPage < tplTotalPages ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full rounded-lg"
                    disabled={tplLoading}
                    onClick={() => setTplPage((p) => p + 1)}
                  >
                    Show more templates
                  </Button>
                ) : null}
              </>
            )}
          </>
        ) : tplView === "recent" ? (
          renderTemplateGrid(recents, "Templates you use will show up here (saved in this browser).")
        ) : (
          renderTemplateGrid(favorites, "Tap the heart on any template to keep it here (saved in this browser).")
        )}
        <Link href="/templates" className="inline-block text-xs font-medium text-muted-foreground hover:text-foreground hover:underline">
          Browse all templates
        </Link>
      </div>
    );
  }

  function renderUploadsPanel() {
    return (
      <div className="space-y-4">
        <div>
          <SectionTitle>Uploads</SectionTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            JPEG, PNG or WebP. You can also drop an image straight onto the canvas. Publishing re-encodes to PNG (max 5 MB).
          </p>
        </div>
        <div className="space-y-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-10 w-full justify-center rounded-lg border-dashed hover:border-foreground/40 hover:text-foreground"
            onClick={() => {
              replaceBaseOnUploadRef.current = false;
              fileInputRef.current?.click();
            }}
          >
            <Upload className="size-4" /> Add image as a new layer
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-10 w-full justify-center rounded-lg border-dashed hover:border-foreground/40 hover:text-foreground"
            onClick={() => {
              replaceBaseOnUploadRef.current = true;
              fileInputRef.current?.click();
            }}
          >
            <ImagePlus className="size-4" /> Replace background image
          </Button>
        </div>
        {uploads.length > 0 ? (
          <ul className="grid grid-cols-3 gap-2 lg:grid-cols-2">
            {uploads.map((u) => (
              <li key={u.id} className="min-w-0">
                <button
                  type="button"
                  onClick={() => void addImageUrl(u.url, u.name)}
                  className="group block w-full overflow-hidden rounded-lg border border-border bg-muted transition-shadow hover:shadow-card focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                  aria-label={`Add ${u.name} to canvas`}
                  title={u.name}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={u.url} alt="" loading="lazy" className="aspect-square w-full object-cover transition-transform duration-200 group-hover:scale-105" />
                </button>
                <p className="mt-1 truncate text-[11px] text-muted-foreground" title={u.name}>{u.name}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Your uploads this session will appear here.</p>
        )}
      </div>
    );
  }

  function renderTextPanel() {
    const textSelected = selKind === "text";
    return (
      <div className="space-y-5">
        <div>
          <SectionTitle>Text</SectionTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            {textSelected
              ? "Tap a preset to restyle the selected text. Full controls are in the properties panel."
              : "Tap a preset to add it — or select text on the canvas first and tap to restyle it."}
          </p>
        </div>
        <div className="space-y-2">
          {TEXT_PRESETS.map((preset) => {
            const s = preset.style;
            const previewBg =
              s.textBackgroundColor || (s.fill === "#111111" || s.fill === "#000000" ? "#ffffff" : undefined);
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => void addTextFromPreset(preset)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-left transition-colors hover:border-foreground/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <span
                  className="block truncate rounded-sm px-1 text-lg leading-tight"
                  style={{
                    fontFamily: s.fontFamily,
                    fontWeight: s.fontWeight === "bold" ? 700 : 400,
                    color: s.fill,
                    backgroundColor: previewBg,
                    WebkitTextStroke: s.strokeWidth > 0 ? `${s.strokeWidth}px ${s.stroke}` : undefined,
                    paintOrder: "stroke fill",
                  }}
                >
                  {s.sampleHindi ?? s.sample}
                </span>
                <span className="mt-1 block text-xs font-medium">{preset.label}</span>
                <span className="block text-[11px] text-muted-foreground">{preset.description}</span>
              </button>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">
          हिंदी टेक्स्ट के लिए “हिंदी meme” preset या properties में Devanagari font चुनें — Hindi text renders with a
          Devanagari-capable font and exports correctly.
        </p>
      </div>
    );
  }

  function renderStickersPanel() {
    return (
      <div className="space-y-4">
        <div>
          <SectionTitle>Stickers</SectionTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            Emoji stickers drawn from your system emoji font — no external or unlicensed artwork. Tap to add, then drag and resize.
          </p>
        </div>
        <div className="grid grid-cols-6 gap-1.5">
          {STICKER_GLYPHS.map((glyph) => (
            <button
              key={glyph}
              type="button"
              onClick={() => addSticker(glyph)}
              aria-label={`Add sticker ${glyph}`}
              className="inline-flex h-11 items-center justify-center rounded-lg border border-border bg-background text-2xl transition-colors hover:border-foreground/40 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              {glyph}
            </button>
          ))}
        </div>
      </div>
    );
  }

  function renderShapesPanel() {
    const shapes: Array<{ id: "rect" | "circle" | "triangle" | "star"; label: string }> = [
      { id: "rect", label: "Rectangle" },
      { id: "circle", label: "Circle" },
      { id: "triangle", label: "Triangle" },
      { id: "star", label: "Star" },
    ];
    return (
      <div className="space-y-4">
        <div>
          <SectionTitle>Shapes</SectionTitle>
          <p className="mt-1 text-xs text-muted-foreground">Tap to add at the centre. Fill, outline, opacity and rotation are in properties.</p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {shapes.map((shape) => (
            <Button
              key={shape.id}
              type="button"
              variant="outline"
              size="sm"
              className="h-12 rounded-lg"
              onClick={() => addShape(shape.id)}
            >
              <Shapes className="size-4" /> {shape.label}
            </Button>
          ))}
        </div>
      </div>
    );
  }

  function renderBackgroundsPanel() {
    return (
      <div className="space-y-5">
        <div className="space-y-3">
          <SectionTitle>Canvas size</SectionTitle>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Canvas size preset">
            {SIZE_PRESETS.map((preset) => (
              <Button
                key={preset.id}
                type="button"
                variant={sizePreset === preset.id ? "default" : "outline"}
                size="sm"
                className="rounded-lg"
                onClick={() => applySize(preset.width, preset.height, preset.id)}
              >
                {preset.label}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <NumberField
              id="canvas-w"
              label="Width"
              value={customW}
              min={200}
              max={2000}
              suffix="px"
              onChange={setCustomW}
            />
            <NumberField
              id="canvas-h"
              label="Height"
              value={customH}
              min={200}
              max={2000}
              suffix="px"
              onChange={setCustomH}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full rounded-lg"
            disabled={customW === canvasSize.width && customH === canvasSize.height}
            onClick={() => applySize(customW, customH, "custom")}
          >
            Apply custom size
          </Button>
          <p className="text-xs text-muted-foreground">
            Exports at {canvasSize.width} × {canvasSize.height} px.
          </p>
        </div>
        <div className="space-y-3 border-t border-border pt-4">
          <SectionTitle>Background colour</SectionTitle>
          <div className="grid grid-cols-6 gap-1.5" role="group" aria-label="Background swatches">
            {BG_SWATCHES.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={`Background ${color}`}
                aria-pressed={bgColor === color}
                onClick={() => applyBgColor(color, true)}
                className={cn(
                  "h-8 rounded-lg border transition-transform hover:scale-105 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
                  bgColor === color ? "border-foreground ring-2 ring-foreground/30 ring-offset-1 ring-offset-background" : "border-border",
                )}
                style={{ backgroundColor: color }}
              />
            ))}
          </div>
          <ColorField
            id="canvas-bg"
            label="Custom colour"
            value={bgColor}
            allowTransparent
            onChange={(c) => applyBgColor(c)}
            onCommit={() => pushHistory()}
          />
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => applyBgColor("#ffffff", true)}>
              White
            </Button>
            <Button
              type="button"
              variant={bgColor === "" ? "default" : "outline"}
              size="sm"
              className="rounded-lg"
              onClick={() => applyBgColor("", true)}
            >
              Transparent
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Transparent exports as a PNG with no background fill.</p>
        </div>
      </div>
    );
  }

  function renderLeftPanel(tab: PanelTab) {
    switch (tab) {
      case "templates":
        return renderTemplatesPanel();
      case "uploads":
        return renderUploadsPanel();
      case "text":
        return renderTextPanel();
      case "stickers":
        return renderStickersPanel();
      case "shapes":
        return renderShapesPanel();
      case "backgrounds":
        return renderBackgroundsPanel();
    }
  }

  /* ---------------------------- properties ---------------------------- */

  function renderTextProperties() {
    const selectedFontId =
      FONT_OPTIONS.find((f) => f.value === textProps.fontFamily)?.id ?? "custom";
    return (
      <div className="space-y-4">
        <SectionTitle>Text</SectionTitle>
        <div className="space-y-1.5">
          <Label htmlFor="text-content">Content</Label>
          <Textarea
            id="text-content"
            value={textProps.text}
            rows={3}
            onChange={(e) => updateActiveText({ text: e.target.value })}
            onBlur={() => pushHistory()}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="text-font">Font</Label>
          <select
            id="text-font"
            value={selectedFontId}
            onChange={(e) => {
              const font = FONT_OPTIONS.find((f) => f.id === e.target.value);
              if (font) {
                void document.fonts.load(`700 40px ${font.value}`).catch(() => undefined);
                updateActiveText({ fontFamily: font.value });
                pushHistory();
              }
            }}
            className="h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
          >
            {FONT_OPTIONS.map((f) => (
              <option key={f.id} value={f.id} style={{ fontFamily: f.value }}>
                {f.label}
              </option>
            ))}
            {selectedFontId === "custom" ? <option value="custom">Custom ({textProps.fontFamily})</option> : null}
          </select>
        </div>
        <div className="flex gap-2" role="group" aria-label="Bold and italic">
          <Button
            type="button"
            variant={textProps.bold ? "default" : "outline"}
            size="sm"
            className="h-8 flex-1 rounded-lg"
            aria-pressed={textProps.bold}
            aria-label="Bold"
            onClick={() => {
              updateActiveText({ bold: !textProps.bold });
              pushHistory();
            }}
          >
            <Bold className="size-4" />
          </Button>
          <Button
            type="button"
            variant={textProps.italic ? "default" : "outline"}
            size="sm"
            className="h-8 flex-1 rounded-lg"
            aria-pressed={textProps.italic}
            aria-label="Italic"
            onClick={() => {
              updateActiveText({ italic: !textProps.italic });
              pushHistory();
            }}
          >
            <Italic className="size-4" />
          </Button>
        </div>
        <Segmented
          label="Alignment"
          value={textProps.textAlign}
          onChange={(v) => {
            updateActiveText({ textAlign: v });
            pushHistory();
          }}
          options={[
            { value: "left", label: <AlignLeft className="size-4" />, ariaLabel: "Align left" },
            { value: "center", label: <AlignCenter className="size-4" />, ariaLabel: "Align center" },
            { value: "right", label: <AlignRight className="size-4" />, ariaLabel: "Align right" },
          ]}
        />
        <SliderField
          id="text-size"
          label={`Font size · ${Math.round(textProps.fontSize)}`}
          value={textProps.fontSize}
          min={12}
          max={180}
          format={(v) => `${Math.round(v)}px`}
          onChange={(v) => updateActiveText({ fontSize: v })}
          onCommit={() => pushHistory()}
        />
        <SliderField
          id="text-box-width"
          label="Box width (wrapping)"
          value={textProps.boxWidth}
          min={100}
          max={canvasSize.width}
          step={10}
          format={(v) => `${Math.round(v)}px`}
          onChange={(v) => updateActiveText({ boxWidth: v })}
          onCommit={() => pushHistory()}
        />
        <div className="grid grid-cols-2 gap-3">
          <ColorField
            id="text-fill"
            label="Fill"
            value={textProps.fill}
            onChange={(v) => updateActiveText({ fill: v })}
            onCommit={() => pushHistory()}
          />
          <ColorField
            id="text-stroke-color"
            label="Outline colour"
            value={textProps.strokeWidth > 0 ? textProps.stroke : "#000000"}
            disabled={textProps.strokeWidth === 0}
            onChange={(v) => updateActiveText({ stroke: v })}
            onCommit={() => pushHistory()}
          />
        </div>
        <SliderField
          id="text-stroke-width"
          label="Outline width"
          value={textProps.strokeWidth}
          min={0}
          max={14}
          step={0.5}
          format={(v) => `${v}px`}
          onChange={(v) => updateActiveText({ strokeWidth: v })}
          onCommit={() => pushHistory()}
        />
        <SliderField
          id="text-line-height"
          label="Line height"
          value={textProps.lineHeight}
          min={0.8}
          max={2}
          step={0.05}
          format={(v) => `${v.toFixed(2)}×`}
          onChange={(v) => updateActiveText({ lineHeight: v })}
          onCommit={() => pushHistory()}
        />
        <SliderField
          id="text-char-spacing"
          label="Letter spacing"
          value={textProps.charSpacing}
          min={-50}
          max={300}
          step={10}
          format={(v) => `${(v / 1000).toFixed(2)} em`}
          onChange={(v) => updateActiveText({ charSpacing: v })}
          onCommit={() => pushHistory()}
        />
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={textProps.shadow}
              onChange={(e) => {
                updateActiveText({ shadow: e.target.checked });
                pushHistory();
              }}
              className="size-4 accent-primary"
            />
            Shadow
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={textProps.textBackgroundColor !== ""}
              onChange={(e) => {
                updateActiveText({ textBackgroundColor: e.target.checked ? "#111111" : "" });
                pushHistory();
              }}
              className="size-4 accent-primary"
            />
            Text background
          </label>
          {textProps.textBackgroundColor !== "" ? (
            <ColorField
              id="text-bg-color"
              label="Background colour"
              value={toHexColor(textProps.textBackgroundColor, "#111111")}
              onChange={(v) => updateActiveText({ textBackgroundColor: v })}
              onCommit={() => pushHistory()}
            />
          ) : null}
        </div>
      </div>
    );
  }

  function renderCommonProperties() {
    return (
      <div className="space-y-4">
        <SectionTitle>Transform</SectionTitle>
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            id="obj-x"
            label="Position X"
            value={objProps.left}
            suffix="px"
            onChange={(v) => updateActiveObject({ left: v })}
            onCommit={() => pushHistory()}
          />
          <NumberField
            id="obj-y"
            label="Position Y"
            value={objProps.top}
            suffix="px"
            onChange={(v) => updateActiveObject({ top: v })}
            onCommit={() => pushHistory()}
          />
        </div>
        <SliderField
          id="obj-rotation"
          label="Rotation"
          value={((objProps.angle + 180) % 360 + 360) % 360 - 180}
          min={-180}
          max={180}
          format={(v) => `${Math.round(v)}°`}
          onChange={(v) => updateActiveObject({ angle: v })}
          onCommit={() => pushHistory()}
        />
        <SliderField
          id="obj-scale"
          label="Scale"
          value={objProps.scalePct}
          min={5}
          max={400}
          step={1}
          format={(v) => `${Math.round(v)}%`}
          onChange={(v) => updateActiveObject({ scalePct: v })}
          onCommit={() => pushHistory()}
        />
        <SliderField
          id="obj-opacity"
          label="Opacity"
          value={objProps.opacity * 100}
          min={5}
          max={100}
          format={(v) => `${Math.round(v)}%`}
          onChange={(v) => updateActiveObject({ opacity: v / 100 })}
          onCommit={() => pushHistory()}
        />
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 flex-1 rounded-lg"
            onClick={() => {
              updateActiveObject({ angle: (objProps.angle + 90) % 360 });
              pushHistory();
            }}
          >
            <RotateCw className="size-3.5" /> Rotate 90°
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 flex-1 rounded-lg"
            onClick={() => moveLayerStep("forward")}
          >
            <BringToFront className="size-3.5" /> Forward
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 flex-1 rounded-lg"
            onClick={() => moveLayerStep("backward")}
          >
            <SendToBack className="size-3.5" /> Backward
          </Button>
        </div>
      </div>
    );
  }

  function renderImageProperties() {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <SectionTitle>Image{isBaseSelected ? " · background" : ""}</SectionTitle>
          {!isBaseSelected ? (
            <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => setAsBaseImage()}>
              Set as background
            </Button>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Flip">
          <Button
            type="button"
            variant={objProps.flipX ? "default" : "outline"}
            size="sm"
            className="h-8 rounded-lg"
            aria-pressed={objProps.flipX}
            onClick={() => {
              updateActiveObject({ flipX: !objProps.flipX });
              pushHistory();
            }}
          >
            <FlipHorizontal2 className="size-4" /> Flip horizontally
          </Button>
          <Button
            type="button"
            variant={objProps.flipY ? "default" : "outline"}
            size="sm"
            className="h-8 rounded-lg"
            aria-pressed={objProps.flipY}
            onClick={() => {
              updateActiveObject({ flipY: !objProps.flipY });
              pushHistory();
            }}
          >
            <FlipVertical2 className="size-4" /> Flip vertically
          </Button>
        </div>
        <div className="space-y-3 rounded-lg border border-border p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Crop</span>
            <Button type="button" variant="ghost" size="sm" className="h-7 rounded-lg text-xs" onClick={resetCrop}>
              Reset crop
            </Button>
          </div>
          <SliderField
            id="crop-left"
            label="Crop left"
            value={crop.left}
            min={0}
            max={60}
            step={1}
            format={(v) => `${Math.round(v)}%`}
            onChange={(v) => applyCrop({ left: v })}
            onCommit={() => pushHistory()}
          />
          <SliderField
            id="crop-right"
            label="Crop right"
            value={crop.right}
            min={0}
            max={60}
            step={1}
            format={(v) => `${Math.round(v)}%`}
            onChange={(v) => applyCrop({ right: v })}
            onCommit={() => pushHistory()}
          />
          <SliderField
            id="crop-top"
            label="Crop top"
            value={crop.top}
            min={0}
            max={60}
            step={1}
            format={(v) => `${Math.round(v)}%`}
            onChange={(v) => applyCrop({ top: v })}
            onCommit={() => pushHistory()}
          />
          <SliderField
            id="crop-bottom"
            label="Crop bottom"
            value={crop.bottom}
            min={0}
            max={60}
            step={1}
            format={(v) => `${Math.round(v)}%`}
            onChange={(v) => applyCrop({ bottom: v })}
            onCommit={() => pushHistory()}
          />
        </div>
        {isBaseSelected ? (
          <p className="text-xs text-muted-foreground">
            The background image can&apos;t be deleted — set another image as background or upload to replace it.
          </p>
        ) : null}
      </div>
    );
  }

  function renderShapeProperties() {
    return (
      <div className="space-y-4">
        <SectionTitle>Shape</SectionTitle>
        <div className="grid grid-cols-2 gap-3">
          <ColorField
            id="shape-fill"
            label="Fill"
            value={objProps.fill}
            onChange={(v) => updateActiveObject({ fill: v })}
            onCommit={() => pushHistory()}
          />
          <ColorField
            id="shape-stroke"
            label="Outline colour"
            value={objProps.strokeWidth > 0 ? objProps.stroke : "#000000"}
            onChange={(v) => updateActiveObject({ stroke: v, strokeWidth: objProps.strokeWidth || 2 })}
            onCommit={() => pushHistory()}
          />
        </div>
        <SliderField
          id="shape-stroke-width"
          label="Outline width"
          value={objProps.strokeWidth}
          min={0}
          max={20}
          step={0.5}
          format={(v) => `${v}px`}
          onChange={(v) => updateActiveObject({ strokeWidth: v })}
          onCommit={() => pushHistory()}
        />
      </div>
    );
  }

  function renderPropertiesPanel() {
    return (
      <div className="space-y-5">
        {selKind === "multi" ? (
          <div className="space-y-4">
            <SectionTitle>{multiCount} objects selected</SectionTitle>
            <SliderField
              id="multi-opacity"
              label="Opacity"
              value={objProps.opacity * 100}
              min={5}
              max={100}
              format={(v) => `${Math.round(v)}%`}
              onChange={(v) => updateActiveObject({ opacity: v / 100 })}
              onCommit={() => pushHistory()}
            />
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">Align</span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ["left", "Left"],
                    ["center", "Centre ↔"],
                    ["right", "Right"],
                    ["top", "Top"],
                    ["middle", "Middle ↕"],
                    ["bottom", "Bottom"],
                  ] as const
                ).map(([mode, label]) => (
                  <Button key={mode} type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => alignActiveSelection(mode)}>
                    {label}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        ) : selKind === "text" ? (
          <>
            {renderTextProperties()}
            {renderCommonProperties()}
          </>
        ) : selKind === "image" ? (
          <>
            {renderImageProperties()}
            {renderCommonProperties()}
          </>
        ) : selKind === "shape" ? (
          <>
            {renderShapeProperties()}
            {renderCommonProperties()}
          </>
        ) : selKind === "other" ? (
          renderCommonProperties()
        ) : (
          <div className="space-y-3">
            <SectionTitle>Properties</SectionTitle>
            <p className="text-sm text-muted-foreground">
              Select text, an image or a shape on the canvas to edit it here. Drag a box around objects to select several at once.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => setLeftTab("text")}>
                <Type className="size-3.5" /> Add text
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-lg"
                onClick={() => {
                  replaceBaseOnUploadRef.current = false;
                  fileInputRef.current?.click();
                }}
              >
                <Upload className="size-3.5" /> Add image
              </Button>
            </div>
          </div>
        )}

        {selKind ? (
          <div className="grid grid-cols-2 gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => void duplicateObject()}>
              <Copy className="size-3.5" /> Duplicate
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="rounded-lg"
              disabled={selKind !== "multi" && isBaseSelected}
              onClick={deleteActive}
            >
              <Trash2 className="size-3.5" /> Delete
            </Button>
          </div>
        ) : null}

        <div className="space-y-4 border-t border-border pt-4">
          <SectionTitle>Document</SectionTitle>
          <div className="space-y-1.5">
            <Label htmlFor="caption">Post caption</Label>
            <Textarea
              id="caption"
              value={caption}
              onChange={(e) => {
                setCaptionState(e.target.value);
                captionRef.current = e.target.value;
                scheduleDraftSave();
              }}
              maxLength={2000}
              rows={3}
              placeholder="Optional caption shown with your meme…"
            />
            <p className="text-right text-xs text-muted-foreground tabular-nums">{caption.length}/2000</p>
          </div>
          <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
            <ColorField
              id="doc-bg"
              label="Canvas background"
              value={bgColor}
              allowTransparent
              onChange={(c) => applyBgColor(c)}
              onCommit={() => pushHistory()}
            />
            <div className="space-y-1.5">
              <Label>Size · {canvasSize.width}×{canvasSize.height}</Label>
              <div className="flex flex-wrap gap-1">
                {SIZE_PRESETS.map((preset) => (
                  <Button
                    key={preset.id}
                    type="button"
                    variant={sizePreset === preset.id ? "default" : "outline"}
                    size="sm"
                    className="rounded-lg"
                    onClick={() => applySize(preset.width, preset.height, preset.id)}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
            </div>
          </div>
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Layers className="mt-0.5 size-3.5 shrink-0" />
            Publishing uploads the exported PNG as a MEME post via the API. Drafts autosave in this browser.
          </p>
          {draftStatus ? <p className="text-xs text-muted-foreground">{draftStatus}</p> : null}
        </div>
      </div>
    );
  }

  function renderLayersPanel() {
    const canvasObjectsCount = layers.length;
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <SectionTitle>Layers · {canvasObjectsCount}</SectionTitle>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 rounded-lg text-xs text-destructive hover:text-destructive"
            disabled={canvasObjectsCount === 0 || (canvasObjectsCount === 1 && layers[0]?.isBase)}
            onClick={() => setClearConfirmOpen(true)}
          >
            <Trash2 className="size-3.5" /> Clear canvas
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">Top layer first. Drag rows to reorder; double-click a name to rename.</p>
        {layers.length === 0 ? (
          <p className="text-sm text-muted-foreground">No layers yet. Add a template, an upload, text or a shape.</p>
        ) : (
          <ul className="space-y-1" aria-label="Canvas layers">
            {layers.map((layer, idx) => {
              const isRenaming = renamingObj === layer.obj;
              return (
                <li
                  key={layer.id}
                  draggable={!isRenaming}
                  onDragStart={(e) => {
                    setDragLayerIdx(idx);
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onDragEnd={() => {
                    setDragLayerIdx(null);
                    setDropLayerIdx(null);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDropLayerIdx(idx);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragLayerIdx === null || dragLayerIdx === idx) return;
                    const canvas = fabricRef.current;
                    if (!canvas) return;
                    const total = canvas.getObjects().length;
                    const fromCanvasIdx = total - 1 - dragLayerIdx;
                    const toCanvasIdx = total - 1 - idx;
                    const dragged = canvas.getObjects()[fromCanvasIdx];
                    if (dragged) moveObjectToCanvasIndex(dragged, toCanvasIdx);
                    setDragLayerIdx(null);
                    setDropLayerIdx(null);
                  }}
                  className={cn(
                    "flex items-center gap-1 rounded-lg border px-1.5 py-1.5 transition-colors",
                    layer.isActive ? "border-foreground/40 bg-muted" : "border-transparent hover:bg-muted/60",
                    dragLayerIdx === idx && "opacity-50",
                    dropLayerIdx === idx && dragLayerIdx !== idx && dragLayerIdx !== null && "border-primary",
                  )}
                >
                  <span className="cursor-grab text-muted-foreground" aria-hidden>
                    <GripVertical className="size-4" />
                  </span>
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none rounded-md"
                    onClick={() => {
                      const canvas = fabricRef.current;
                      if (!canvas || layer.obj.evented === false) return;
                      canvas.setActiveObject(layer.obj);
                      canvas.requestRenderAll();
                      refreshSelection();
                    }}
                    onDoubleClick={() => {
                      if (isTextObject(layer.obj)) {
                        const canvas = fabricRef.current;
                        if (canvas && layer.obj.evented !== false) {
                          canvas.setActiveObject(layer.obj);
                          (layer.obj as IText).enterEditing?.();
                          canvas.requestRenderAll();
                        }
                      } else {
                        setRenamingObj(layer.obj);
                        setRenameValue(layer.label.startsWith("Background") ? "" : layer.label);
                      }
                    }}
                    aria-label={`Select ${layer.label}`}
                    title="Click to select · double-click text to edit, other layers to rename"
                  >
                    <ImagePlus className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0">
                      {isRenaming ? null : (
                        <>
                          <span className="block truncate text-sm font-medium">
                            {layer.label}
                            {layer.isBase ? (
                              <span className="ml-1.5 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">base</span>
                            ) : null}
                          </span>
                          <span className="block text-[11px] text-muted-foreground">{layer.detail}</span>
                        </>
                      )}
                    </span>
                  </button>
                  {isRenaming ? (
                    <Input
                      autoFocus
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onBlur={() => {
                        const name = renameValue.trim();
                        if (name) nameMapRef.current.set(layer.obj, name);
                        setRenamingObj(null);
                        refreshLayers();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                        if (e.key === "Escape") setRenamingObj(null);
                      }}
                      className="h-7 flex-1 text-sm"
                      aria-label="Layer name"
                      placeholder={layer.detail}
                    />
                  ) : null}
                  {!isRenaming ? (
                    <span className="flex shrink-0 items-center" onClick={(e) => e.stopPropagation()}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={layer.visible ? `Hide ${layer.label}` : `Show ${layer.label}`}
                        onClick={() => {
                          const canvas = fabricRef.current;
                          if (!canvas) return;
                          const hiding = layer.visible;
                          layer.obj.set("visible", !layer.visible);
                          layer.obj.dirty = true;
                          if (hiding && canvas.getActiveObject() === layer.obj) {
                            canvas.discardActiveObject();
                          }
                          canvas.requestRenderAll();
                          refreshLayers();
                          pushHistory();
                        }}
                      >
                        {layer.visible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={layer.locked ? `Unlock ${layer.label}` : `Lock ${layer.label}`}
                        aria-pressed={layer.locked}
                        onClick={() => {
                          const canvas = fabricRef.current;
                          if (!canvas) return;
                          const locked = !layer.locked;
                          layer.obj.set({
                            lockMovementX: locked,
                            lockMovementY: locked,
                            lockRotation: locked,
                            lockScalingX: locked,
                            lockScalingY: locked,
                          });
                          layer.obj.set("selectable", !locked);
                          layer.obj.set("evented", !locked);
                          layer.obj.dirty = true;
                          if (locked && canvas.getActiveObject() === layer.obj) canvas.discardActiveObject();
                          canvas.requestRenderAll();
                          refreshLayers();
                          pushHistory();
                        }}
                      >
                        {layer.locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        className="hidden sm:inline-flex"
                        aria-label={`Duplicate ${layer.label}`}
                        onClick={() => void duplicateObject(layer.obj)}
                      >
                        <Copy className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Delete ${layer.label}`}
                        disabled={layer.isBase}
                        onClick={() => {
                          const canvas = fabricRef.current;
                          if (!canvas || layer.isBase) return;
                          canvas.remove(layer.obj);
                          if (canvas.getActiveObject() === layer.obj) canvas.discardActiveObject();
                          canvas.requestRenderAll();
                          refreshSelection();
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }

  function renderRightPanel() {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="border-b border-border bg-muted/40 px-3 py-2.5">
          <Segmented
            label=""
            value={rightTab}
            onChange={setRightTab}
            options={[
              { value: "props", label: "Properties" },
              { value: "layers", label: `Layers${layers.length ? ` (${layers.length})` : ""}` },
            ]}
          />
        </div>
        <motion.div
          key={rightTab}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
          className="editor-panel-scroll min-h-0 flex-1 overflow-y-auto p-4"
        >
          {rightTab === "props" ? renderPropertiesPanel() : renderLayersPanel()}
        </motion.div>
      </div>
    );
  }

  const leftPanelLabel = PANEL_ITEMS.find((i) => i.id === leftTab)?.label ?? "Tools";

  /* --------------------------------- render --------------------------------- */

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      {/* Top toolbar */}
      <header className="relative z-20 border-b border-border bg-card">
        <div className="flex min-h-12 flex-wrap items-center gap-x-2 gap-y-1.5 px-3 py-1.5 sm:px-4">
          <Link href="/" className={buttonVariants({ variant: "ghost", size: "sm" })}>
            <ArrowLeft className="size-4" /> <span className="hidden sm:inline">Feed</span>
          </Link>
          <span className="hidden h-5 w-px bg-border sm:block" aria-hidden />
          <Input
            value={docName}
            onChange={(e) => {
              setDocName(e.target.value);
              docNameRef.current = e.target.value;
              scheduleDraftSave();
            }}
            aria-label="Document name"
            className="h-7 w-28 border-transparent bg-transparent px-1.5 text-body font-semibold tracking-tight shadow-none hover:border-border focus-visible:border-ring sm:w-48"
            placeholder="Untitled meme"
          />
          {draftStatus ? (
            <span className="hidden text-xs text-muted-foreground lg:inline" role="status">{draftStatus}</span>
          ) : null}
          <div className="ml-auto flex w-full flex-wrap items-center justify-end gap-1.5 sm:w-auto sm:justify-start">
            <Button type="button" variant="outline" size="icon-sm" className="rounded-lg" aria-label="Undo" disabled={!canUndo || !ready} onClick={() => void applyHistory(-1)}>
              <Undo2 className="size-4" />
            </Button>
            <Button type="button" variant="outline" size="icon-sm" className="rounded-lg" aria-label="Redo" disabled={!canRedo || !ready} onClick={() => void applyHistory(1)}>
              <Redo2 className="size-4" />
            </Button>
            <span className="mx-0.5 hidden h-5 w-px bg-border md:block" aria-hidden />
            <div className="hidden items-center gap-0.5 md:flex" aria-label="Zoom controls">
              <Button type="button" variant="ghost" size="icon-sm" className="rounded-lg" aria-label="Zoom out" onClick={() => zoomByFactor(0.8)}>
                <Minus className="size-4" />
              </Button>
              <button
                type="button"
                onClick={fitView}
                className="min-w-11 rounded-md px-1 py-1 text-center text-xs font-medium tabular-nums hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                aria-label="Fit canvas to screen"
                title="Fit to screen (0)"
              >
                {zoomPct}%
              </button>
              <Button type="button" variant="ghost" size="icon-sm" className="rounded-lg" aria-label="Zoom in" onClick={() => zoomByFactor(1.25)}>
                <Plus className="size-4" />
              </Button>
              <Button type="button" variant="ghost" size="icon-sm" className="rounded-lg" aria-label="Fit to screen" onClick={fitView}>
                <Maximize2 className="size-4" />
              </Button>
            </div>
            <span className="mx-0.5 hidden h-5 w-px bg-border md:block" aria-hidden />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="rounded-lg lg:hidden"
              aria-label="Open properties"
              onClick={() => setRightSheetOpen(true)}
            >
              <SlidersHorizontal className="size-4" />
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" className="hidden rounded-lg sm:inline-flex" aria-label="Keyboard shortcuts" onClick={() => setShortcutsOpen(true)}>
              <Keyboard className="size-4" />
            </Button>
            <Button type="button" variant="outline" size="sm" className="rounded-lg" disabled={!ready} onClick={() => void exportPng(true)}>
              <Download className="size-3.5" /> <span className="hidden sm:inline">Export</span> PNG
            </Button>
            <Button type="button" size="sm" className="rounded-lg px-4" disabled={!ready || publishing || blocked} onClick={() => void publish()}>
              {publishing ? "Publishing…" : postId ? "Save changes" : "Publish"}
            </Button>
          </div>
        </div>
      </header>

      {/* Banners */}
      {(loadError || blocked || notice || publishedPostId || pendingDraft || status === "unauthenticated" || status === "error") ? (
        <div className="z-10 space-y-2 border-b border-border bg-background px-3 py-2 sm:px-4">
          {loadError ? <ErrorState error={loadError} title="Something needs attention" onRetry={() => setLoadError(null)} /> : null}
          {blocked ? (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              You can only edit your own posts.
            </p>
          ) : null}
          {notice ? (
            <p role="status" className="rounded-lg border border-border bg-card px-3 py-2 text-sm text-muted-foreground">{notice}</p>
          ) : null}
          {publishedPostId ? (
            <p role="status" className="rounded-lg border border-border bg-card px-3 py-2 text-sm">
              {postId ? "Changes saved. " : "Published. "}
              <Link href={`/posts/${publishedPostId}`} className="font-medium underline underline-offset-2">
                View post
              </Link>
            </p>
          ) : null}
          {pendingDraft ? (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2">
              <p className="text-sm" role="status">
                <span className="font-medium">Unsaved draft found</span>{" "}
                <span className="text-muted-foreground">
                  saved {new Date(pendingDraft.savedAt).toLocaleString()} — restore it, or discard and start from the last published version.
                </span>
              </p>
              <div className="ml-auto flex gap-1.5">
                <Button type="button" size="sm" className="rounded-lg" onClick={() => void restoreDraft()}>
                  Restore draft
                </Button>
                <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={discardDraft}>
                  Discard
                </Button>
              </div>
            </div>
          ) : null}
          {status === "error" ? (
            <ErrorState error={authError} title="Couldn't check your session" onRetry={() => void refresh()} />
          ) : null}
          {status === "unauthenticated" ? (
            <UnauthenticatedPrompt message="You can design freely, but log in to publish your meme." />
          ) : null}
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1">
        {/* Left icon rail (desktop) */}
        <nav className="editor-panel-scroll hidden w-16 shrink-0 flex-col gap-1 overflow-y-auto border-r border-border bg-card p-2 lg:flex" aria-label="Editor tools">
          {PANEL_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = leftTab === item.id && !leftSheetOpen;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setLeftTab((prev) => (prev === item.id ? null : item.id))}
                aria-pressed={active}
                aria-label={item.label}
                className={cn(
                  "group/tool relative flex w-full flex-col items-center gap-1 rounded-lg px-1 py-2 text-[10px] font-medium transition-all duration-150 ease-out active:scale-95 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
                  active ? "font-semibold text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {active ? (
                  <motion.span
                    layoutId="editor-tool-pill"
                    className="absolute inset-0 rounded-lg bg-primary/10"
                    transition={{ type: "spring", stiffness: 500, damping: 42, mass: 0.6 }}
                  />
                ) : null}
                <Icon className={cn("relative z-10 size-5 transition-transform duration-150 group-hover/tool:scale-110", active && "text-primary")} />
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setRightTab("layers");
            }}
            aria-pressed={rightTab === "layers"}
            aria-label="Layers"
            className={cn(
              "mt-auto flex w-full flex-col items-center gap-1 rounded-lg px-1 py-2 text-[10px] font-medium transition-all duration-150 ease-out active:scale-95 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
              rightTab === "layers" ? "bg-primary/10 font-semibold text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Layers className={cn("size-5", rightTab === "layers" && "text-primary")} />
            Layers
            {layers.length ? (
              <span className="rounded-full bg-muted px-1.5 text-[10px] leading-4 font-medium tabular-nums text-muted-foreground">{layers.length}</span>
            ) : null}
          </button>
        </nav>

        {/* Left panel (desktop) */}
        <AnimatePresence>
          {isDesktop && leftTab ? (
            <motion.aside
              key="editor-left-panel"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15, ease: "easeOut" }}
              className="editor-panel-scroll hidden w-[280px] shrink-0 flex-col overflow-y-auto border-r border-border bg-card lg:flex"
              aria-label={leftPanelLabel}
            >
              <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-card/95 px-4 py-3 backdrop-blur">
                <h2 className="text-body font-semibold tracking-tight">{leftPanelLabel}</h2>
                <Button type="button" variant="ghost" size="icon-xs" aria-label="Close panel" onClick={() => setLeftTab(null)}>
                  <X className="size-4" />
                </Button>
              </div>
              <motion.div
                key={leftTab}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, ease: "easeOut" }}
                className="p-4"
              >
                {renderLeftPanel(leftTab)}
              </motion.div>
            </motion.aside>
          ) : null}
        </AnimatePresence>

        {/* Centre canvas */}
        <section className="editor-canvas relative min-w-0 flex-1" aria-label="Canvas">
          <div
            ref={stageRef}
            className={cn("editor-stage absolute inset-0 overflow-hidden", blocked && "pointer-events-none opacity-60")}
            onDragOver={(e) => e.preventDefault()}
            onDrop={onStageDrop}
          >
            {artRect && bgColor === "" ? (
              <div
                aria-hidden
                className="bg-checker absolute"
                style={{ left: artRect.x, top: artRect.y, width: artRect.w, height: artRect.h }}
              />
            ) : null}
            <canvas ref={canvasElRef} />
          </div>

          {artRect ? (
            <div
              aria-hidden
              className="pointer-events-none absolute z-[1] border border-primary/70"
              style={{ left: artRect.x, top: artRect.y, width: artRect.w, height: artRect.h }}
            />
          ) : null}

          {guides.x !== null ? (
            <div aria-hidden className="pointer-events-none absolute top-0 bottom-0 w-px bg-primary/80" style={{ left: guides.x }} />
          ) : null}
          {guides.y !== null ? (
            <div aria-hidden className="pointer-events-none absolute right-0 left-0 h-px bg-primary/80" style={{ top: guides.y }} />
          ) : null}

          {selKind ? (
            <div className="scrollbar-none absolute top-3 left-1/2 z-10 flex max-w-[94%] -translate-x-1/2 items-center gap-0.5 overflow-x-auto rounded-full border border-border bg-card/95 p-1 shadow-pop" role="toolbar" aria-label="Selected object actions">
              <Button type="button" variant="ghost" size="icon-sm" className="rounded-full" aria-label="Duplicate selected" onClick={() => void duplicateObject()}>
                <Copy className="size-4" />
              </Button>
              {selKind === "image" ? (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="rounded-full"
                    aria-label="Flip horizontally"
                    aria-pressed={objProps.flipX}
                    onClick={() => {
                      updateActiveObject({ flipX: !objProps.flipX });
                      pushHistory();
                    }}
                  >
                    <FlipHorizontal2 className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="rounded-full"
                    aria-label="Flip vertically"
                    aria-pressed={objProps.flipY}
                    onClick={() => {
                      updateActiveObject({ flipY: !objProps.flipY });
                      pushHistory();
                    }}
                  >
                    <FlipVertical2 className="size-4" />
                  </Button>
                </>
              ) : null}
              {selKind !== "multi" ? (
                <>
                  <Button type="button" variant="ghost" size="icon-sm" className="rounded-full" aria-label="Bring forward" onClick={() => moveLayerStep("forward")}>
                    <BringToFront className="size-4" />
                  </Button>
                  <Button type="button" variant="ghost" size="icon-sm" className="rounded-full" aria-label="Send backward" onClick={() => moveLayerStep("backward")}>
                    <SendToBack className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="rounded-full"
                    aria-label="Rotate 90 degrees"
                    onClick={() => {
                      updateActiveObject({ angle: (objProps.angle + 90) % 360 });
                      pushHistory();
                    }}
                  >
                    <RotateCw className="size-4" />
                  </Button>
                </>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="rounded-full text-destructive hover:text-destructive"
                aria-label="Delete selected"
                disabled={selKind !== "multi" && isBaseSelected}
                onClick={deleteActive}
              >
                <Trash2 className="size-4" />
              </Button>
              <span className="h-5 w-px bg-border" aria-hidden />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="rounded-full"
                aria-label="Clear selection"
                onClick={() => {
                  fabricRef.current?.discardActiveObject();
                  fabricRef.current?.requestRenderAll();
                }}
              >
                <X className="size-4" />
              </Button>
            </div>
          ) : null}

          <button
            type="button"
            onClick={openBackgrounds}
            className="absolute bottom-16 left-3 z-10 rounded-full border border-border bg-card/95 px-2.5 py-1 text-xs font-medium tabular-nums shadow-sm hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none sm:bottom-3"
            aria-label={`Canvas size ${canvasSize.width} by ${canvasSize.height}. Open canvas settings`}
          >
            {canvasSize.width} × {canvasSize.height}
          </button>

          <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-full border border-border bg-card/95 p-1 shadow-pop" role="toolbar" aria-label="Canvas view controls">
            <Button type="button" variant="ghost" size="icon-sm" className="rounded-full" aria-label="Zoom out" onClick={() => zoomByFactor(0.8)}>
              <Minus className="size-4" />
            </Button>
            <button
              type="button"
              onClick={fitView}
              className="min-w-11 rounded-full px-1 py-1 text-center text-xs font-medium tabular-nums hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              aria-label="Fit canvas to screen"
            >
              {zoomPct}%
            </button>
            <Button type="button" variant="ghost" size="icon-sm" className="rounded-full" aria-label="Zoom in" onClick={() => zoomByFactor(1.25)}>
              <Plus className="size-4" />
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" className="rounded-full" aria-label="Fit to screen" onClick={fitView}>
              <Maximize2 className="size-4" />
            </Button>
            <span className="h-5 w-px bg-border" aria-hidden />
            <Button
              type="button"
              variant={panMode ? "default" : "ghost"}
              size="icon-sm"
              className="rounded-full"
              aria-label="Pan canvas"
              aria-pressed={panMode}
              title="Pan (hold Space)"
              onClick={() => setPanModeState((v) => !v)}
            >
              <Hand className="size-4" />
            </Button>
            <Button
              type="button"
              variant={!panMode ? "default" : "ghost"}
              size="icon-sm"
              className="rounded-full"
              aria-label="Select objects"
              aria-pressed={!panMode}
              title="Select and move objects"
              onClick={() => setPanModeState(false)}
            >
              <MousePointer2 className="size-4" />
            </Button>
          </div>

          <p className="pointer-events-none absolute right-3 bottom-3 z-10 hidden text-xs text-muted-foreground xl:block">
            Ctrl+wheel zoom · Space pan · 0 fit · ? shortcuts
          </p>
        </section>

        {/* Right sidebar (desktop) */}
        {isDesktop ? (
          <aside className="flex w-[300px] shrink-0 flex-col border-l border-border bg-card" aria-label="Properties and layers">
            {renderRightPanel()}
          </aside>
        ) : null}
      </div>

      {/* Mobile bottom tool bar */}
      <nav className="scrollbar-none flex items-stretch gap-0.5 overflow-x-auto border-t border-border bg-card px-1.5 py-1.5 lg:hidden" aria-label="Editor tools">
        {PANEL_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              aria-label={item.label}
              onClick={() => openLeftPanel(item.id)}
              className="flex min-w-0 flex-1 basis-0 flex-col items-center gap-0.5 rounded-lg px-0.5 py-1.5 text-[10px] font-medium text-muted-foreground transition-all duration-150 ease-out hover:bg-muted hover:text-foreground active:scale-95 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <Icon className="size-5 shrink-0" />
              <span className="hidden min-[430px]:inline">{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          aria-label="Layers"
          onClick={() => {
            setRightTab("layers");
            setRightSheetOpen(true);
          }}
          className="flex min-w-0 flex-1 basis-0 flex-col items-center gap-0.5 rounded-lg px-0.5 py-1.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <Layers className="size-5 shrink-0" />
          <span className="hidden min-[430px]:inline">Layers</span>
        </button>
        <button
          type="button"
          aria-label="Adjust"
          onClick={() => {
            setRightTab("props");
            setRightSheetOpen(true);
          }}
          className="flex min-w-0 flex-1 basis-0 flex-col items-center gap-0.5 rounded-lg px-0.5 py-1.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <SlidersHorizontal className="size-5 shrink-0" />
          <span className="hidden min-[430px]:inline">Adjust</span>
        </button>
      </nav>

      {/* Single shared upload input (panels render in one place at a time) */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={onUploadInput}
        aria-label="Upload image"
      />

      {/* Mobile sheets */}
      <Sheet open={leftSheetOpen && !isDesktop} onOpenChange={setLeftSheetOpen}>
        <SheetContent side="left" className="w-[86vw] max-w-[330px] p-0">
          <SheetHeader className="border-b border-border bg-muted/40">
            <SheetTitle>{leftPanelLabel}</SheetTitle>
            <SheetDescription>Editor tools</SheetDescription>
          </SheetHeader>
          <div className="editor-panel-scroll min-h-0 flex-1 overflow-y-auto p-4">
            {!isDesktop && leftTab ? renderLeftPanel(leftTab) : null}
          </div>
        </SheetContent>
      </Sheet>
      <Sheet open={rightSheetOpen && !isDesktop} onOpenChange={setRightSheetOpen}>
        <SheetContent side="right" className="w-[88vw] max-w-[340px] p-0">
          <SheetHeader className="border-b border-border bg-muted/40">
            <SheetTitle>{rightTab === "layers" ? "Layers" : "Properties"}</SheetTitle>
            <SheetDescription>Selected object and canvas settings</SheetDescription>
          </SheetHeader>
          {!isDesktop ? renderRightPanel() : null}
        </SheetContent>
      </Sheet>

      {/* Clear canvas confirmation */}
      <Dialog open={clearConfirmOpen} onOpenChange={setClearConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Clear the canvas?</DialogTitle>
            <DialogDescription>
              This removes every text, shape, sticker and extra image layer. The background image stays. You can undo this with Ctrl+Z.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-lg" onClick={() => setClearConfirmOpen(false)}>
              Keep layers
            </Button>
            <Button type="button" variant="destructive" className="rounded-lg" onClick={clearCanvas}>
              Clear canvas
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Shortcuts help */}
      <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <DialogContent className="max-h-[86vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Keyboard shortcuts</DialogTitle>
            <DialogDescription>Works while editing the canvas (not while typing in a field).</DialogDescription>
          </DialogHeader>
          <dl className="space-y-1.5 text-sm">
            {[
              ["Ctrl / Cmd + Z", "Undo"],
              ["Ctrl / Cmd + Shift + Z or Ctrl + Y", "Redo"],
              ["Ctrl / Cmd + S", "Save draft in this browser"],
              ["Ctrl / Cmd + D", "Duplicate selected"],
              ["Ctrl / Cmd + C / V", "Copy / paste object"],
              ["Delete / Backspace", "Delete selected (background is protected)"],
              ["Arrow keys (Shift = ×10)", "Nudge selected by 1px (10px)"],
              ["0", "Fit canvas to screen"],
              ["Ctrl / Cmd + + / −", "Zoom in / out"],
              ["Space (hold)", "Pan canvas"],
              ["Esc", "Clear selection / exit pan"],
              ["Ctrl + scroll", "Zoom to cursor"],
              ["?", "This shortcuts panel"],
            ].map(([keys, action]) => (
              <div key={keys} className="flex items-baseline justify-between gap-4 border-b border-border/60 pb-1.5 last:border-0">
                <dt className="font-medium tabular-nums">{keys}</dt>
                <dd className="text-right text-muted-foreground">{action}</dd>
              </div>
            ))}
          </dl>
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-lg" onClick={() => setShortcutsOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
