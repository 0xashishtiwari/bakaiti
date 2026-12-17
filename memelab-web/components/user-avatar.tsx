import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { initials } from "@/lib/format";
import type { PublicUser } from "@/lib/api/types";
import { cn } from "@/lib/utils";

export function UserAvatar({
  user,
  size = "default",
  className,
}: {
  user: Pick<PublicUser, "displayName" | "username" | "avatarUrl">;
  size?: "default" | "sm" | "lg" | "xl";
  className?: string;
}) {
  return (
    <Avatar size={size} className={cn("shrink-0", className)}>
      {user.avatarUrl ? <AvatarImage src={user.avatarUrl} alt={user.displayName} /> : null}
      <AvatarFallback>{initials(user.displayName || user.username)}</AvatarFallback>
    </Avatar>
  );
}
