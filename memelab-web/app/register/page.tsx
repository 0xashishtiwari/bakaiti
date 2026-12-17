import { RegisterForm } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";

export default function RegisterPage() {
  return (
    <AuthShell>
      <div>
        <h1 className="text-[26px] font-bold tracking-[-0.01em]">Create your account</h1>
        <p className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground">
          Create memes. Share laughs. Join the chaos.
        </p>
      </div>
      <div className="mt-7">
        <RegisterForm />
      </div>
    </AuthShell>
  );
}
