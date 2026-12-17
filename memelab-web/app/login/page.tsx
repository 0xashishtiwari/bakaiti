import { Suspense } from "react";
import { LoginForm } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";

async function LoginContent({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const next = typeof params.next === "string" ? params.next : undefined;
  return (
    <>
      <div>
        <h1 className="text-[26px] font-bold tracking-[-0.01em]">Welcome back</h1>
        <p className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground">
          Log in to BAKAITI to post, like and join the conversation.
        </p>
      </div>
      <div className="mt-7">
        <LoginForm next={next} />
      </div>
    </>
  );
}

export default function LoginPage(props: PageProps<"/login">) {
  return (
    <AuthShell>
      <Suspense
        fallback={
          <div>
            <h1 className="text-[26px] font-bold tracking-[-0.01em]">Welcome back</h1>
            <p className="mt-1.5 text-[15px] text-muted-foreground">Loading…</p>
          </div>
        }
      >
        <LoginContent {...props} />
      </Suspense>
    </AuthShell>
  );
}
