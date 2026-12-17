"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Eye, EyeOff } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { ApiError } from "@/lib/api/errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <motion.p
      key={message}
      initial={{ opacity: 0, y: -2 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.15, ease: "easeOut" }}
      role="alert"
      className="text-[13px] text-destructive"
    >
      {message}
    </motion.p>
  );
}

function GeneralError({ error }: { error: ApiError | null }) {
  if (!error) return null;
  // Field-level errors are shown under their inputs; the summary shows the rest.
  const hasFieldErrors = error.errors.length > 0;
  const message = hasFieldErrors ? "Please fix the highlighted fields." : error.message;
  return (
    <motion.p
      key={message}
      initial={{ opacity: 0, y: -2 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.15, ease: "easeOut" }}
      role="alert"
      className="rounded-[10px] border border-destructive/25 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive"
    >
      {message}
    </motion.p>
  );
}

const inputClass = "h-10 rounded-[10px] bg-background px-3.5 transition-shadow duration-150";
const submitClass =
  "h-10 w-full rounded-[10px] text-[15px] font-semibold shadow-none transition-colors duration-150";

function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  placeholder,
  ariaInvalid,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  placeholder: string;
  ariaInvalid?: boolean;
  hint?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          type={show ? "text" : "password"}
          autoComplete={autoComplete}
          required
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={ariaInvalid}
          className={cn(inputClass, "pr-11")}
          placeholder={placeholder}
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? "Hide password" : "Show password"}
          aria-pressed={show}
          className="absolute top-1/2 right-1 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {show ? <EyeOff className="size-[18px]" strokeWidth={1.9} /> : <Eye className="size-[18px]" strokeWidth={1.9} />}
        </button>
      </div>
      {hint ? <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

const formMotion = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.22, ease: "easeOut" as const },
};

export function LoginForm({ next }: { next?: string }) {
  const router = useRouter();
  const { login, status } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await login({ email: email.trim(), password });
      router.push(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError("Login failed"));
    } finally {
      setPending(false);
    }
  };

  return (
    <motion.form onSubmit={submit} className="space-y-4" noValidate {...formMotion}>
      <GeneralError error={error} />
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={!!error?.fieldMessage("email")}
          className={inputClass}
          placeholder="you@example.com"
        />
        <FieldError message={error?.fieldMessage("email")} />
      </div>
      <div className="space-y-1.5">
        <PasswordField
          id="password"
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          placeholder="Your password"
          ariaInvalid={!!error?.fieldMessage("password")}
        />
        <FieldError message={error?.fieldMessage("password")} />
      </div>
      <Button type="submit" className={submitClass} disabled={pending || status === "loading"}>
        {pending ? "Logging in…" : "Log in"}
      </Button>
      <p className="pt-1 text-center text-sm text-muted-foreground">
        New to BAKAITI?{" "}
        <Link href="/register" className="font-medium text-foreground underline-offset-2 hover:underline">
          Create an account
        </Link>
      </p>
    </motion.form>
  );
}

export function RegisterForm() {
  const router = useRouter();
  const { register } = useAuth();
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (password !== confirmPassword) {
      setConfirmError("Passwords don’t match.");
      return;
    }
    setConfirmError(null);
    setPending(true);
    setError(null);
    try {
      await register({
        username: username.trim(),
        email: email.trim(),
        password,
        ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
      });
      router.push("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError("Registration failed"));
    } finally {
      setPending(false);
    }
  };

  return (
    <motion.form onSubmit={submit} className="space-y-4" noValidate {...formMotion}>
      <GeneralError error={error} />
      <div className="space-y-1.5">
        <Label htmlFor="username">Username</Label>
        <Input
          id="username"
          autoComplete="username"
          required
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          aria-invalid={!!error?.fieldMessage("username")}
          className={inputClass}
          placeholder="meme_fan"
        />
        <p className={cn("text-xs leading-relaxed text-muted-foreground", error?.fieldMessage("username") && "hidden")}>
          3–30 characters: letters, numbers and underscores.
        </p>
        <FieldError message={error?.fieldMessage("username")} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="displayName">
          Display name <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Input
          id="displayName"
          autoComplete="name"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          aria-invalid={!!error?.fieldMessage("displayName")}
          className={inputClass}
          placeholder="Meme Fan"
        />
        <FieldError message={error?.fieldMessage("displayName")} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={!!error?.fieldMessage("email")}
          className={inputClass}
          placeholder="you@example.com"
        />
        <FieldError message={error?.fieldMessage("email")} />
      </div>
      <div className="space-y-1.5">
        <PasswordField
          id="password"
          label="Password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            if (confirmError) setConfirmError(null);
          }}
          autoComplete="new-password"
          placeholder="At least 8 characters"
          ariaInvalid={!!error?.fieldMessage("password")}
          hint={
            error?.fieldMessage("password")
              ? undefined
              : "Minimum 8 characters with upper, lower, number and special character."
          }
        />
        <FieldError message={error?.fieldMessage("password")} />
      </div>
      <div className="space-y-1.5">
        <PasswordField
          id="confirm-password"
          label="Confirm password"
          value={confirmPassword}
          onChange={(value) => {
            setConfirmPassword(value);
            if (confirmError) setConfirmError(null);
          }}
          autoComplete="new-password"
          placeholder="Repeat your password"
          ariaInvalid={!!confirmError}
        />
        <FieldError message={confirmError ?? undefined} />
      </div>
      <Button type="submit" className={submitClass} disabled={pending}>
        {pending ? "Creating account…" : "Create account"}
      </Button>
      <p className="pt-1 text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-foreground underline-offset-2 hover:underline">
          Log in
        </Link>
      </p>
    </motion.form>
  );
}
