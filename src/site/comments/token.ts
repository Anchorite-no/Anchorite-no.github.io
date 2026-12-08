// 本机存着的登录（令牌和续期令牌）还能不能用：读评论的服务（api.ts）在发评论前、读登录状态时都按这里判断。

import type { Grant } from "../../lib/thread.ts";

/** 令牌离过期不到这么久（毫秒）就当它过期了，先换新的：免得发到一半过期。 */
export const TOKEN_MARGIN = 60_000;

type Expiry = Pick<Grant, "expiresAt" | "refresh" | "refreshExpiresAt">;

/** 令牌还能直接用：不过期（expiresAt 是 0），或者离过期还远。 */
export function tokenFresh(s: Expiry, now: number): boolean {
  return !s.expiresAt || now < s.expiresAt - TOKEN_MARGIN;
}

/** 续期令牌也没用了（没有，或者已经过期）：只能重新登录。 */
export function refreshGone(s: Expiry, now: number): boolean {
  return !s.refresh || (!!s.refreshExpiresAt && now > s.refreshExpiresAt);
}
