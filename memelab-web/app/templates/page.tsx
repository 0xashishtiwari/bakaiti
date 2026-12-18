"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Flame, PenSquare, Search } from "lucide-react";
import { useTemplateCategories, useTemplates } from "@/hooks/use-templates";
import { useTrendingTopics } from "@/hooks/use-trends";
import type { TemplateSection } from "@/lib/api/types";
import { TemplateCard } from "@/components/template-card";
import { EmptyState, ErrorState, SectionHeading } from "@/components/feedback-states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const LIMIT = 20;

type SectionId = "all" | TemplateSection | "bollywood" | "cricket" | "reactions";

const SECTIONS: Array<{ id: SectionId; label: string }> = [
  { id: "all", label: "All templates" },
  { id: "trending", label: "Trending Now" },
  { id: "new", label: "New This Week" },
  { id: "india", label: "Popular in India" },
  { id: "global", label: "Global Trends" },
  { id: "bollywood", label: "Bollywood" },
  { id: "cricket", label: "Cricket" },
  { id: "reactions", label: "Reactions" },
  { id: "classic", label: "Classic Templates" },
];

const SECTION_CATEGORY: Partial<Record<SectionId, string>> = {
  bollywood: "Bollywood",
  cricket: "Cricket",
  reactions: "Reactions",
};

const SOURCE_LABELS: Record<string, string> = {
  IMGFLIP: "Imgflip",
  REDDIT: "Reddit",
  GOOGLE_TRENDS: "Google Trends",
  X: "X",
};

function formatTrendDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function TemplatesContent() {
  const searchParams = useSearchParams();
  const [searchInput, setSearchInput] = useState(searchParams.get("search") ?? "");
  const [search, setSearch] = useState(searchParams.get("search") ?? "");
  const [category, setCategory] = useState<string>(searchParams.get("category") ?? "");
  const [section, setSection] = useState<SectionId>("all");
  const [page, setPage] = useState(1);

  const { categories } = useTemplateCategories();
  const { topics } = useTrendingTopics(8);
  // Bollywood/Cricket/Reactions are category-backed sections; the rest map
  // to the backend `section` ordering/filter.
  const activeCategory = SECTION_CATEGORY[section] ?? category;
  const backendSection: TemplateSection | undefined =
    section === "all" || section === "bollywood" || section === "cricket" || section === "reactions"
      ? undefined
      : section;
  const { templates, totalPages, total, loading, error, refetch } = useTemplates({
    search: search || undefined,
    category: activeCategory || undefined,
    section: backendSection,
    page,
    limit: LIMIT,
  });

  // Debounce search; reset to the first page on filter changes.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const selectCategory = (next: string) => {
    setCategory(next);
    setPage(1);
  };

  const selectSection = (next: SectionId) => {
    setSection(next);
    setPage(1);
    if (next === "all") setCategory("");
  };

  const pillClass = (active: boolean) =>
    cn(
      "relative overflow-hidden rounded-full border px-3 py-1.5 text-sm font-medium transition-all duration-150 ease-out active:scale-[0.96]",
      active
        ? "border-foreground text-background"
        : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
    );

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
      <SectionHeading title="Templates" description="Pick a template to open it in the editor — or upload your own image there." />

      <div className="mt-6 flex flex-col gap-3">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search templates…"
            aria-label="Search templates"
            className="h-10 rounded-lg bg-card pl-10 shadow-none"
          />
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Template section">
          {SECTIONS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => selectSection(id)}
              className={pillClass(section === id)}
              aria-pressed={section === id}
            >
              {section === id ? (
                <motion.span
                  layoutId="templates-section-pill"
                  className="absolute inset-0 rounded-full bg-foreground"
                  transition={{ type: "spring", stiffness: 500, damping: 42, mass: 0.6 }}
                />
              ) : null}
              <span className="relative z-10">{label}</span>
            </button>
          ))}
        </div>
        {categories.length > 0 ? (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Category filter">
            <button
              type="button"
              onClick={() => selectCategory("")}
              className={pillClass(category === "")}
              aria-pressed={category === ""}
            >
              {category === "" ? (
                <motion.span
                  layoutId="templates-category-pill"
                  className="absolute inset-0 rounded-full bg-foreground"
                  transition={{ type: "spring", stiffness: 500, damping: 42, mass: 0.6 }}
                />
              ) : null}
              <span className="relative z-10">All</span>
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => selectCategory(cat)}
                className={pillClass(category === cat)}
                aria-pressed={category === cat}
              >
                {category === cat ? (
                  <motion.span
                    layoutId="templates-category-pill"
                    className="absolute inset-0 rounded-full bg-foreground"
                    transition={{ type: "spring", stiffness: 500, damping: 42, mass: 0.6 }}
                  />
                ) : null}
                <span className="relative z-10">{cat}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {topics.length > 0 ? (
        <section aria-label="Trending topics" className="mt-6">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold">
            <Flame className="size-4 text-muted-foreground" aria-hidden /> Trending Now
          </h2>
          <ul className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {topics.map((topic) => (
              <li
                key={topic.id}
                className="flex flex-col items-start gap-1 rounded-2xl border border-border bg-card px-3.5 py-2.5 text-sm sm:flex-row sm:items-center sm:gap-2 sm:rounded-full sm:py-1 sm:pr-3 sm:pl-3"
              >
                <span className="font-medium">{topic.name}</span>
                <span className="text-xs text-muted-foreground">
                  {SOURCE_LABELS[topic.source] ?? topic.source}
                  {topic.category ? ` · ${topic.category}` : ""}
                  {topic.region ? ` · ${topic.region === "IN" ? "India" : "Global"}` : ""}
                  {` · ${formatTrendDate(topic.trendDate)}`}
                </span>
                {topic.templateId ? (
                  <Link
                    href={`/editor?templateId=${topic.templateId}`}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-foreground underline-offset-2 hover:underline"
                  >
                    <PenSquare className="size-3.5" aria-hidden /> Use template
                  </Link>
                ) : (
                  <span className="text-xs text-muted-foreground">Discovery · template pending review</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="mt-6">
        {loading ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="aspect-[4/3] rounded-xl" />
            ))}
          </div>
        ) : error ? (
          <ErrorState error={error} title="Could not load templates" onRetry={refetch} />
        ) : templates.length === 0 ? (
          <EmptyState
            title="No templates found"
            description={
              search || activeCategory
                ? "Try a different search or category."
                : section !== "all"
                  ? "Nothing here yet — approved trends appear here as they're discovered and reviewed."
                  : "No templates have been seeded yet. You can upload your own image in the editor."
            }
          />
        ) : (
          <>
            <p className="pb-3 text-sm text-muted-foreground">
              {total} {total === 1 ? "template" : "templates"}
              {search ? (
                <>
                  {" "}
                  matching “<span className="font-medium text-foreground">{search}</span>”
                </>
              ) : null}
            </p>
            <motion.div layout className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              <AnimatePresence mode="popLayout">
                {templates.map((template, i) => (
                  <motion.div
                    key={template.id}
                    layout
                    initial={{ opacity: 0, y: 10, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    transition={{ duration: 0.2, delay: Math.min(i * 0.03, 0.25), ease: "easeOut" }}
                  >
                    <TemplateCard template={template} />
                  </motion.div>
                ))}
              </AnimatePresence>
            </motion.div>

            {totalPages > 1 ? (
              <nav className="flex items-center justify-center gap-3 pt-6" aria-label="Template pages">
                <Button type="button" variant="outline" size="sm" className="rounded-lg" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  <ChevronLeft className="size-4" /> Previous
                </Button>
                <span className="text-sm text-muted-foreground">
                  Page {page} of {totalPages}
                </span>
                <Button type="button" variant="outline" size="sm" className="rounded-lg" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                  Next <ChevronRight className="size-4" />
                </Button>
              </nav>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

export default function TemplatesPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
          <p className="text-sm text-muted-foreground">Loading templates…</p>
        </div>
      }
    >
      <TemplatesContent />
    </Suspense>
  );
}
