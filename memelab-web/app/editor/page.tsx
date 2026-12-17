import { Suspense } from "react";
import { EditorLoader } from "@/components/editor/editor-loader";

async function EditorContent({ searchParams }: PageProps<"/editor">) {
  const params = await searchParams;
  const templateId = typeof params.templateId === "string" ? params.templateId : undefined;
  const postId = typeof params.postId === "string" ? params.postId : undefined;
  // Starter-catalogue templates arrive as a direct (CORS-enabled) image URL.
  const imageUrl =
    typeof params.imageUrl === "string" && /^https:\/\//i.test(params.imageUrl)
      ? params.imageUrl
      : undefined;
  const imageName = typeof params.name === "string" ? params.name : undefined;
  return <EditorLoader templateId={templateId} postId={postId} imageUrl={imageUrl} imageName={imageName} />;
}

export default function EditorPage(props: PageProps<"/editor">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-7xl px-4 py-4 sm:px-6">
          <p className="rounded-xl border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
            Loading the editor…
          </p>
        </div>
      }
    >
      <EditorContent {...props} />
    </Suspense>
  );
}
