"use client";

import { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { LayoutTemplate, PenSquare } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import type { TemplateItem } from "@/lib/api/types";

export function TemplateCard({ template }: { template: TemplateItem }) {
  const editorHref = `/editor?templateId=${template.id}`;
  const [imageBroken, setImageBroken] = useState(false);
  return (
    <motion.article
      whileHover={{ y: -3 }}
      whileTap={{ scale: 0.98 }}
      transition={{ type: "spring", stiffness: 400, damping: 28 }}
      className="group h-full overflow-hidden rounded-xl border border-border bg-card transition-shadow duration-200 hover:shadow-card"
    >
      <Link href={editorHref} className="relative block overflow-hidden focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset focus-visible:outline-none" aria-label={`Use template ${template.name}`}>
        {imageBroken ? (
          <span className="flex aspect-[4/3] w-full items-center justify-center bg-muted" aria-hidden>
            <LayoutTemplate className="size-8 text-muted-foreground/50" />
          </span>
        ) : (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={template.imageUrl}
            alt={`${template.name} template`}
            onError={() => setImageBroken(true)}
            className="aspect-[4/3] w-full bg-muted object-cover transition-transform duration-300 ease-out group-hover:scale-[1.05]"
            loading="lazy"
          />
        )}
        <span className="absolute inset-0 bg-foreground/0 transition-colors duration-200 group-hover:bg-foreground/5" aria-hidden />
        <span className="absolute right-2.5 bottom-2.5 inline-flex translate-y-1 items-center gap-1 rounded-md bg-foreground px-2.5 py-1 text-xs font-semibold text-background opacity-0 shadow-sm transition-all duration-200 group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:opacity-100">
          <PenSquare className="size-3" /> Use template
        </span>
      </Link>
      <div className="flex items-center gap-2 px-3.5 py-3">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold">{template.name}</h3>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {template.category}
            {template.trendDate
              ? ` · ${new Date(template.trendDate).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`
              : ""}
          </p>
          {template.attribution ? (
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground/80">{template.attribution}</p>
          ) : null}
        </div>
        <Link
          href={editorHref}
          className={buttonVariants({ variant: "outline", size: "sm" })}
          aria-label={`Use template ${template.name} in the editor`}
        >
          <PenSquare className="size-3.5" /> Use
        </Link>
      </div>
    </motion.article>
  );
}
