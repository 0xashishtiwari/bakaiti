import { Suspense } from "react";
import { UserProfile } from "@/components/user-profile";
import { PostListSkeleton } from "@/components/feedback-states";

async function UserContent({ params }: PageProps<"/users/[username]">) {
  const { username } = await params;
  return <UserProfile key={username} username={username} />;
}

export default function UserPage(props: PageProps<"/users/[username]">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-xl px-4 py-8">
          <PostListSkeleton count={2} />
        </div>
      }
    >
      <UserContent {...props} />
    </Suspense>
  );
}
