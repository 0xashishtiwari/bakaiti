"use client";

import { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { LayoutTemplate } from "lucide-react";
import { useTemplates } from "@/hooks/use-templates";
import { Logo } from "@/components/site-sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import type { TemplateItem } from "@/lib/api/types";

function PreviewCard({ template, index }: { template: TemplateItem; index: number }) {
  const [broken, setBroken] = useState(false);
  return (
    <motion.figure
      variants={{
        hidden: { opacity: 0, y: 10 },
        show: { opacity: 1, y: 0, transition: { duration: 0.22, ease: "easeOut" } },
      }}
      className={
        "overflow-hidden rounded-xl border border-border bg-card shadow-card " +
        (index % 2 === 0 ? "-rotate-[0.6deg]" : "rotate-[0.6deg]")
      }
    >
      {broken ? (
        <span className="flex aspect-[4/3] w-full items-center justify-center bg-muted" aria-hidden>
          <LayoutTemplate className="size-7 text-muted-foreground/50" />
        </span>
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={template.imageUrl}
          alt={`${template.name} template preview`}
          loading="lazy"
          onError={() => setBroken(true)}
          className="aspect-[4/3] w-full bg-muted object-cover"
        />
      )}
      <figcaption className="flex items-baseline justify-between gap-2 px-3 py-2">
        <span className="truncate text-[13px] font-medium">{template.name}</span>
        <span className="shrink-0 text-xs text-muted-foreground capitalize">{template.category}</span>
      </figcaption>
    </motion.figure>
  );
}

function TemplateCollage() {
  const { templates, loading, error } = useTemplates({ page: 1, limit: 4 });

  if (loading) {
    return (
      <div className="grid max-w-md grid-cols-2 gap-3" aria-hidden>
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="aspect-[4/3] w-full rounded-xl" />
        ))}
      </div>
    );
  }
  if (error || templates.length === 0) return null;

  return (
    <motion.div
      initial="hidden"
      animate="show"
      transition={{ staggerChildren: 0.07, delayChildren: 0.15 }}
      className={templates.length === 1 ? "max-w-sm" : "grid max-w-md grid-cols-2 gap-3"}
    >
      {templates.map((template, i) => (
        <PreviewCard key={template.id} template={template} index={i} />
      ))}
    </motion.div>
  );
}

export function AuthBrandPanel() {
  return (
    <aside className="relative hidden flex-col overflow-hidden bg-muted/60 px-10 py-9 lg:flex xl:px-14" aria-label="BAKAITI">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: "easeOut" }}
        className="flex h-full flex-col"
      >
        <Link href="/" className="w-fit" aria-label="BAKAITI home">
          <Logo />
        </Link>

        <div className="mt-auto max-w-md pt-16">
          <h2 className="text-[34px] leading-[1.15] font-bold tracking-[-0.02em] text-foreground">
            Internet pe bakaiti,
            <br />
            yahan hoti hai.
          </h2>
          <p className="mt-3 max-w-sm text-[15px] leading-relaxed text-muted-foreground">
            Create memes. Share laughs. Join the chaos — a desi community of creators, trends and
            templates, right on your feed.
          </p>
        </div>

        <div className="mt-10">
          <TemplateCollage />
        </div>

        <p className="mt-auto pt-10 text-[13px] text-muted-foreground">
          BAKAITI — memes, posts and everything the timeline invents next.
        </p>
      </motion.div>
    </aside>
  );
}
