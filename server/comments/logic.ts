// 登录服务里不碰网络的部分：给 GitHub App 签名、认哪些网页能来调、cookie、限频、登录完回到哪。
// 都是给输入看输出，测试在 logic.test.ts。

import { createPrivateKey, sign } from "node:crypto";

const b64url = (buf: Buffer | string) => Buffer.from(buf).toString("base64url");

/**
 * GitHub App 的身份证明（JWT，RS256）：拿它去换装在博客仓库上的那个安装的令牌。
 * 签发时间往前拨 60 秒，防服务器和 GitHub 的钟差一点；GitHub 最多认 10 分钟，这里给 9 分钟。
 */
export function appJwt(appId: string, privateKeyPem: string, nowSec: number): string {
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ iat: nowSec - 60, exp: nowSec + 540, iss: appId }));
  const sig = sign("RSA-SHA256", Buffer.from(`${head}.${body}`), createPrivateKey(privateKeyPem));
  return `${head}.${body}.${b64url(sig)}`;
}

/** 这个网页能不能来调（CORS）：只认博客自己和本地开发的地址，原样回给浏览器；别的一律不认。 */
export function allowOrigin(origin: string | undefined, allowed: readonly string[]): string | null {
  return origin && allowed.includes(origin) ? origin : null;
}

/**
 * 登录完回到哪：只能是认得的网页（防人借这个服务把读者带去别的站）。认得就返回规范的网址，不认得返回 null。
 * 网址里原来的 # 后面那截去掉：回来时要在那里放一次性的码。
 */
export function safeReturn(url: string | null | undefined, allowed: readonly string[]): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!allowed.includes(u.origin)) return null;
  u.hash = "";
  return u.href;
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      out[k] = part.slice(i + 1).trim();
    }
  }
  return out;
}

/**
 * 固定窗口限频：同一个人（或同一个地址）在 windowMs 里最多 limit 次。时间从外面传进来，好测。
 * 最多记 maxKeys 个：窗口长（一天）时有人换着地址来，过期的清不掉，表会一直长。满了丢掉最早记下的那个：宁可放过
 * 几下，也不能让真读者一整天都被拒。过期的隔一会儿清一次，不是每来一个就扫整张表。
 */
export class RateLimit {
  private hits = new Map<string, { start: number; n: number }>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;
  private swept = 0;
  constructor(limit: number, windowMs: number, maxKeys = 100_000) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.maxKeys = maxKeys;
  }

  /** 这一次算不算数：没超就记上返回 true，超了返回 false。 */
  hit(key: string, now: number): boolean {
    const h = this.hits.get(key);
    if (!h || now - h.start >= this.windowMs) {
      if (h) this.hits.delete(key);
      if (this.hits.size > 10000 && now - this.swept > 60_000) this.sweep(now);
      if (this.hits.size >= this.maxKeys) this.hits.delete(this.hits.keys().next().value as string);
      this.hits.set(key, { start: now, n: 1 });
      return true;
    }
    if (h.n >= this.limit) return false;
    h.n++;
    return true;
  }

  private sweep(now: number): void {
    this.swept = now;
    for (const [k, h] of this.hits) if (now - h.start >= this.windowMs) this.hits.delete(k);
  }
}

/**
 * 限频认的「同一个地址」：IPv4 是整个地址；IPv6 取前 64 位（一户人家一般拿到一整个 /64，脚本换着末尾的地址就能绕过）。
 * IPv4 映射成的 IPv6（::ffff:1.2.3.4）当 IPv4 算。
 */
export function ipKey(ip: string): string {
  const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (v4) return v4[1];
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.split("::");
  const a = head ? head.split(":") : [];
  const b = tail ? tail.split(":") : [];
  const full = ip.includes("::") ? [...a, ...Array(Math.max(8 - a.length - b.length, 0)).fill("0"), ...b] : a;
  return `${full
    .slice(0, 4)
    .map((g) => (parseInt(g, 16) || 0).toString(16))
    .join(":")}::/64`;
}

/** 到时间就忘的小表：一次性的码、读者令牌认出的是谁、文章在不在，都用它记一会儿。 */
export class TtlMap<V> {
  private items = new Map<string, { value: V; until: number }>();
  private readonly ttlMs: number;
  constructor(ttlMs: number) {
    this.ttlMs = ttlMs;
  }

  get(key: string, now: number): V | undefined {
    const it = this.items.get(key);
    if (!it) return undefined;
    if (now >= it.until) {
      this.items.delete(key);
      return undefined;
    }
    return it.value;
  }

  set(key: string, value: V, now: number): void {
    this.items.set(key, { value, until: now + this.ttlMs });
    if (this.items.size > 10000) for (const [k, it] of this.items) if (now >= it.until) this.items.delete(k);
  }

  /** 拿出来就删掉（一次性的码只能用一次）。 */
  take(key: string, now: number): V | undefined {
    const v = this.get(key, now);
    this.items.delete(key);
    return v;
  }

  delete(key: string): void {
    this.items.delete(key);
  }
}

/** 登录换来的东西，交给读者的浏览器。时间都换成绝对的毫秒，浏览器好判断过没过期。 */
export interface Grant {
  token: string;
  /** 令牌什么时候过期（GitHub App 的用户令牌 8 小时）。0 表示不过期。 */
  expiresAt: number;
  refresh: string;
  refreshExpiresAt: number;
}

/** GitHub 换令牌时的错 → 读者看得懂的一句话（英文原文只进日志）。 */
const GRANT_ERROR: Record<string, string> = {
  bad_verification_code: "这次登录的码过期了",
  bad_refresh_token: "登录过期了",
  unverified_user_email: "这个 GitHub 账号的邮箱还没验证",
  access_denied: "在 GitHub 上取消了授权",
  incorrect_client_credentials: "评论服务的配置不对",
  redirect_uri_mismatch: "评论服务的配置不对",
};

/** GitHub 换令牌接口的回答 → Grant。回答里带着 error（码过期了、用过了）就返回一句中文的原因。 */
export function toGrant(res: Record<string, unknown>, now: number): Grant | string {
  if (typeof res.error === "string") return GRANT_ERROR[res.error] ?? "GitHub 没给令牌";
  if (typeof res.access_token !== "string") return "GitHub 没给令牌";
  const secs = (k: string) => (typeof res[k] === "number" ? (res[k] as number) : Number(res[k]) || 0);
  return {
    token: res.access_token,
    expiresAt: secs("expires_in") ? now + secs("expires_in") * 1000 : 0,
    refresh: typeof res.refresh_token === "string" ? res.refresh_token : "",
    refreshExpiresAt: secs("refresh_token_expires_in") ? now + secs("refresh_token_expires_in") * 1000 : 0,
  };
}

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/**
 * 文章页的字，拿来查读者引的那句话是不是真在文章里（防人借这个服务用随便什么字开帖子）。
 * 去掉脚本、样式、标签，解开实体，空白全去掉：选区里的换行、公式两份字（读屏的和看的）都按页面上的顺序算，
 * 和浏览器里选中的字（Range.toString）对得上。
 */
export function pageText(html: string): string {
  return html
    .replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
      }
      return ENTITY[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, "");
}

/** 放进 <script> 里的 JSON：把 < 转义，内容里的「</script>」就关不掉标签。 */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

/**
 * 登录完 GitHub 把读者送回来的那一页。
 * - 小窗口登录的（读者还在文章页上）：结果交给打开它的那一页，只交给认得的那个网址来源。没登录上也交回去
 *   （{ error }），由文章页在登录按钮旁边说为什么、给「再登录一次」：错在哪就在哪说（第 7 条）。只有知道文章页
 *   来源时（sure）才交。窗口不自己关：文章页收到了由它来关；消息丢了（文章页换了、没在听），窗口留着，
 *   过一会儿还开着就在原地说清楚，登录好了的给一个带码回文章的链接，登录照样能接上。
 * - 整页跳过来的（手机上小窗口被拦了）：带着一次性的码回到文章，文章再拿码换令牌，令牌不进网址和浏览历史。
 *   没登录上就在这一页说清楚，给回文章的链接。
 * - 什么都没带（后退回到了已经用过的登录）：安静地回到文章，不报错（第 10 条）。
 */
export function callbackPage(o: { origin: string; back: string; sure?: boolean; grant?: Grant; code?: string; error?: string }): string {
  const data = scriptJson(o);
  return `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${o.error ? "没登录上" : "登录"}</title>
<style>body{font:16px/1.7 system-ui,sans-serif;margin:3em auto;max-width:28em;padding:0 20px;color:#141414}a{color:inherit}</style>
<p id="msg">${o.error ? "没登录上。" : "正在回到文章……"}</p>
<script>
const o = ${data};
const msg = document.getElementById("msg");
// 回文章的链接：是小窗口的话，回到原来那页（carry 时把原来那页带到这个地址上，登录接在那页），再关掉自己，
// 不在小窗口里另开一份文章（来去同路）。原来那页已经关了、带不过去：照普通链接在这个窗口里打开，登录照样接上。
// 中键、Ctrl 点、新标签页打开照常是普通链接。
// 带过去时原来那页若还在同一篇上，只是网址 # 后面变了、不会重新加载：文章页要连 hashchange 一起听 #comments-login。
const back = (text, href, carry) => {
  const a = document.createElement("a"); a.href = href; a.textContent = text;
  a.addEventListener("click", (e) => {
    const op = window.opener;
    if (!op || op.closed || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    try {
      if (carry) op.location.href = href;
      op.focus();
      window.close();
    } catch (_) {
      location.href = href;
    }
  });
  msg.append(" ", a);
};
if (o.error) {
  msg.textContent = "没登录上：" + o.error + "。";
  back("回到文章", o.back, false);
  if (window.opener && o.sure) window.opener.postMessage({ anchoriteLogin: { error: o.error } }, o.origin);
} else if (window.opener && o.grant) {
  window.opener.postMessage({ anchoriteLogin: o.grant }, o.origin);
  setTimeout(() => {
    msg.textContent = "登录好了，但原来那页文章没有反应（可能关了或换了一篇）。";
    back("回到文章接着登录", o.back + "#comments-login=" + encodeURIComponent(o.code || ""), true);
  }, 2000);
} else if (o.code) {
  location.replace(o.back + "#comments-login=" + encodeURIComponent(o.code));
} else {
  location.replace(o.back);
}
</script>
</html>`;
}
