"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { LayoutTemplate, PenSquare, Search } from "lucide-react";
import { STARTER_CATALOGUE, type StarterCatalogueItem } from "@/lib/starter-catalogue";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

function editorHref(item: StarterCatalogueItem) {
  return `/editor?imageUrl=${encodeURIComponent(item.imageUrl)}&name=${encodeURIComponent(item.name)}`;
}

/** Template thumbnail with a graceful fallback if the host image ever fails. */
function StarterThumb({ item, className }: { item: StarterCatalogueItem; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) {
    return (
      <span
        className={cn("flex items-center justify-center bg-muted text-muted-foreground/60", className)}
        aria-hidden
      >
        <LayoutTemplate className="size-5" />
      </span>
    );
  }
  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={item.imageUrl}
      alt={`${item.name} meme template`}
      loading="lazy"
      decoding="async"
      onError={() => setBroken(true)}
      className={cn("bg-muted object-cover", className)}
    />
  );
}

/**
 * Starter catalogue discovery section. Every entry is a ready-to-use blank
 * meme template with a verified Imgflip image — selecting one opens it in
 * the editor with the image already loaded.
 */
export function StarterCatalogueAside() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("");

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of STARTER_CATALOGUE) counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    return [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return STARTER_CATALOGUE.filter((item) => {
      if (category && item.category !== category) return false;
      if (!q) return true;
      return `${item.name} ${item.category} ${item.mood}`.toLowerCase().includes(q);
    });
  }, [query, category]);

  const openWithCategory = (name: string) => {
    setCategory(name);
    setOpen(true);
  };

  return (
    <section aria-label="Starter catalogue" className="rounded-xl border border-border bg-card p-4 shadow-card">
      <div className="flex items-baseline justify-between">
        <h2 className="text-body font-bold tracking-tight">Starter memes</h2>
        <button
          type="button"
          onClick={() => {
            setCategory("");
            setOpen(true);
          }}
          className="rounded-sm text-caption font-medium text-muted-foreground transition-all duration-150 ease-out hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:outline-none active:scale-95"
        >
          Browse all
        </button>
      </div>
      <p className="mt-1.5 text-caption leading-caption text-muted-foreground">
        {STARTER_CATALOGUE.length} ready-to-use meme templates. Pick one to open it in the editor.
      </p>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {categories.slice(0, 5).map(({ name, count }) => (
          <button
            key={name}
            type="button"
            onClick={() => openWithCategory(name)}
            className="rounded-full border border-border px-3 py-1 text-caption font-medium text-muted-foreground transition-all duration-150 ease-out hover:-translate-y-px hover:border-foreground/30 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:outline-none active:scale-95"
          >
            {name} · {count}
          </button>
        ))}
      </div>
      <ul className="mt-2">
        {STARTER_CATALOGUE.slice(0, 3).map((item) => (
          <li key={item.id}>
            <Link
              href={editorHref(item)}
              className="group flex w-full items-center gap-3 rounded-lg px-1 py-2 text-left transition-colors duration-150 hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:outline-none"
              aria-label={`Use template ${item.name} in the editor`}
            >
              <StarterThumb item={item} className="size-12 shrink-0 rounded-lg border border-border transition-transform duration-200 group-hover:scale-105" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{item.name}</span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                  {item.mood} · {item.category}
                </span>
              </span>
              <PenSquare className="size-4 shrink-0 text-muted-foreground opacity-0 transition-all duration-150 group-hover:opacity-100" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[88vh] max-w-[min(94vw,640px)] flex-col gap-0 p-0 sm:max-w-[min(94vw,640px)]">
          <DialogHeader className="border-b border-border px-5 py-4">
            <DialogTitle>Starter memes</DialogTitle>
            <DialogDescription>
              {STARTER_CATALOGUE.length} blank meme templates with images ready to go — pick one to
              open it in the editor.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 px-5 py-4">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search memes, moods, categories…"
                aria-label="Search starter memes"
                className="h-10 rounded-lg bg-background pl-10"
              />
            </div>
            <div className="editor-panel-scroll flex flex-wrap gap-1.5" role="group" aria-label="Catalogue category">
              <button
                type="button"
                onClick={() => setCategory("")}
                aria-pressed={category === ""}
                className={cn(
                  "rounded-full border px-3 py-1 text-caption font-medium transition-all duration-150 ease-out focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:outline-none active:scale-95",
                  category === ""
                    ? "border-foreground bg-foreground text-background"
                    : "border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                )}
              >
                All · {STARTER_CATALOGUE.length}
              </button>
              {categories.map(({ name, count }) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setCategory(name)}
                  aria-pressed={category === name}
                  className={cn(
                    "rounded-full border px-3 py-1 text-caption font-medium transition-all duration-150 ease-out focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:outline-none active:scale-95",
                    category === name
                      ? "border-foreground bg-foreground text-background"
                      : "border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                  )}
                >
                  {name} · {count}
                </button>
              ))}
            </div>
          </div>
          <div className="editor-panel-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-5">
            {filtered.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No starter memes match. Try a different search.
              </p>
            ) : (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {filtered.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={editorHref(item)}
                      className="group block overflow-hidden rounded-xl border border-border bg-card transition-all duration-200 hover:-translate-y-0.5 hover:shadow-card focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                      aria-label={`Use template ${item.name} in the editor`}
                    >
                      <span className="relative block overflow-hidden">
                        <StarterThumb item={item} className="aspect-[4/3] w-full transition-transform duration-300 ease-out group-hover:scale-105" />
                        <span className="absolute right-2 bottom-2 inline-flex translate-y-1 items-center gap-1 rounded-md bg-foreground px-2 py-0.5 text-[11px] font-semibold text-background opacity-0 shadow-sm transition-all duration-200 group-hover:translate-y-0 group-hover:opacity-100">
                          <PenSquare className="size-3" /> Use
                        </span>
                      </span>
                      <span className="block px-2.5 py-2">
                        <span className="block truncate text-[13px] font-medium">{item.name}</span>
                        <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                          {item.mood} · {item.category}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <p className="pt-3 text-xs leading-relaxed text-muted-foreground">
              Showing {filtered.length} of {STARTER_CATALOGUE.length}. Templates are hosted by Imgflip;
              underlying film/series frames belong to their original rights holders.
            </p>
          </div>
          <div className="border-t border-border px-5 py-3">
            <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => setOpen(false)}>
              Close
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
