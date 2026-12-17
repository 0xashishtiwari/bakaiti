"use client";

import { useState } from "react";
import { ImageOff } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

interface MemeImageProps {
  src: string;
  alt: string;
  /**
   * Height cap for portrait images (landscape/square are bounded by width).
   * Any CSS length works (e.g. "82vh" for the lightbox).
   */
  maxHeight?: number | string;
  eager?: boolean;
  className?: string;
  /** Slow zoom of the artwork on ancestor `.group` hover (clipped by the frame). */
  hoverZoom?: boolean;
}

/**
 * Meme image that never distorts and never letterboxes.
 *
 * The API returns no dimensions, so the natural size is measured on load and
 * the frame adopts the bitmap's own aspect ratio: the box hugs the image
 * exactly (no `object-contain` bands like the old `max-h` + `w-full` combo),
 * portrait images are height-capped and centred, landscape/square fill the
 * available width. Until the size is known a skeleton reserves space.
 */
export function MemeImage({ src, alt, maxHeight = 560, className, eager = false, hoverZoom = false }: MemeImageProps) {
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [broken, setBroken] = useState(false);
  const [prevSrc, setPrevSrc] = useState(src);
  if (prevSrc !== src) {
    setPrevSrc(src);
    setDims(null);
    setBroken(false);
  }

  if (broken) {
    return (
      <div
        className={cn(
          "flex h-36 w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-border bg-muted/40 text-muted-foreground",
          className,
        )}
        role="img"
        aria-label="Image unavailable"
      >
        <ImageOff className="size-5" strokeWidth={1.8} aria-hidden />
        <span className="text-caption">Image unavailable</span>
      </div>
    );
  }

  const aspect = dims ? dims.w / dims.h : null;
  const maxHeightCss = typeof maxHeight === "number" ? `${maxHeight}px` : maxHeight;
  const frameStyle =
    dims && aspect
      ? {
          aspectRatio: `${dims.w} / ${dims.h}`,
          width: dims.h > dims.w ? `min(100%, calc(${maxHeightCss} * ${aspect}))` : "100%",
          marginInline: "auto" as const,
        }
      : undefined;

  return (
    <div
      className={cn("relative w-full overflow-hidden rounded-lg border border-border bg-muted/40", className)}
      style={frameStyle}
    >
      {!dims ? <Skeleton className="aspect-[4/3] max-h-[440px] w-full rounded-none" aria-hidden /> : null}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        onLoad={(e) => {
          const natW = e.currentTarget.naturalWidth;
          const natH = e.currentTarget.naturalHeight;
          if (natW > 0 && natH > 0) setDims({ w: natW, h: natH });
        }}
        onError={() => setBroken(true)}
        className={cn(
          "absolute inset-0 h-full w-full object-contain",
          hoverZoom && "transition-transform duration-300 ease-out group-hover:scale-[1.04]",
        )}
      />
    </div>
  );
}
