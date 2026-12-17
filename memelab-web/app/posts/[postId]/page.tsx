import { Suspense } from "react";
import { PostDetail } from "@/components/post-detail";
import { PostCardSkeleton } from "@/components/feedback-states";

async function PostContent({ params }: PageProps<"/posts/[postId]">) {
  const { postId } = await params;
  return <PostDetail postId={postId} />;
}

export default function PostPage(props: PageProps<"/posts/[postId]">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-xl px-4 py-8">
          <PostCardSkeleton />
        </div>
      }
    >
      <PostContent {...props} />
    </Suspense>
  );
}
