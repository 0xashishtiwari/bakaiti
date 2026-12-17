"use client";

import dynamic from "next/dynamic";

const MemeEditor = dynamic(
  () => import("@/components/editor/meme-editor").then((m) => m.MemeEditor),
  {
    ssr: false,
    loading: () => (
      <div className="mx-auto w-full max-w-7xl px-4 py-4 sm:px-6">
        <p className="rounded-xl border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          Loading the editor…
        </p>
      </div>
    ),
  },
);

export function EditorLoader({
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
  return <MemeEditor templateId={templateId} postId={postId} imageUrl={imageUrl} imageName={imageName} />;
}
