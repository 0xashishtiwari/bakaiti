import type { Post } from "@/lib/api/types";

/**
 * Accounts created by local smoke/integration harnesses (usernames like
 * `smoke_…`, `realdb_…`, `redesign_…`). Their posts are verification
 * scaffolding, not community content, and must never appear in public
 * surfaces (feed, trending, profiles). Real users don't pick these
 * prefixes; if a harness ever creates accounts differently, remove the
 * accounts from the database instead of widening this pattern.
 */
const HARNESS_USERNAME = /^(smoke|realdb|redesign)_/i;

export function isHarnessPost(post: Pick<Post, "author">): boolean {
  return HARNESS_USERNAME.test(post.author.username);
}

export function filterHarnessPosts<T extends Pick<Post, "author">>(posts: T[]): T[] {
  return posts.filter((post) => !isHarnessPost(post));
}
