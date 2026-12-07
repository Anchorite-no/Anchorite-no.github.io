// 博客评论的登录服务。博客在 GitHub Pages 上，只能发现成的文件；读者用 GitHub 登录、换令牌这一步要一把不能
// 放进网页的密钥，所以放在这里。它不存任何评论：评论、喜欢都在博客仓库的 GitHub Discussions 里。
//
//   GET  /login?return=<文章网址>   带读者去 GitHub 授权（文章页开一个小窗口打开它）
//   GET  /callback                  GitHub 送回来：换令牌，交给文章页
//   POST /claim     {code}           整页跳回来的（小窗口被拦了）：拿一次性的码换令牌
//   POST /refresh   {refresh}        令牌过期了换新的
//   GET  /threads?post=<id>          一篇文章的帖子和评论（没登录的读者看的；记 30 秒）
//   POST /threads   {帖子描述}       找到或开一个帖子（要带读者的令牌）：第一次评论、喜欢一句话之前
//   GET  /health
//
// 配置见 .env.example。没有依赖，Node 24 直接跑：node server/comments/main.ts

import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { checkRef } from "../../src/lib/thread.ts";
import { GitHub, GitHubError, type Config } from "./github.ts";
import { allowOrigin, callbackPage, parseCookies, RateLimit, safeReturn, TtlMap, type Grant } from "./logic.ts";

function env(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === "") {
    console.error(`缺少环境变量 ${name}（见 server/comments/.env.example）`);
    process.exit(1);
  }
  return v;
}

const site = env("SITE", "https://anchorite-no.github.io").replace(/\/$/, "");
const [owner, repo] = env("REPO", "Anchorite-no/Anchorite-no.github.io").split("/");
const keyFile = process.env.GITHUB_PRIVATE_KEY_FILE;
const cfg: Config = {
  appId: env("GITHUB_APP_ID"),
  clientId: env("GITHUB_CLIENT_ID"),
  clientSecret: env("GITHUB_CLIENT_SECRET"),
  privateKey: keyFile ? readFileSync(keyFile, "utf8") : env("GITHUB_PRIVATE_KEY").replace(/\\n/g, "\n"),
  owner,
  repo,
  category: env("CATEGORY", "评论"),
  site,
  publicUrl: env("PUBLIC_URL").replace(/\/$/, ""),
};
/** 能来调的网页：博客自己，加上本地开发的地址（DEV_ORIGINS，逗号隔开）。 */
const origins = [site, ...(process.env.DEV_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean)];
const port = Number(process.env.PORT ?? 8787);
/** 在 Nginx / Caddy 后面：读者的地址看 X-Forwarded-For。 */
const behindProxy = process.env.TRUST_PROXY !== "0";
/** 开帖子之前问一下博客这篇文章在不在（本地写新文章、还没发布时可以关掉）。 */
const checkPosts = process.env.CHECK_POSTS !== "0";
const secureCookie = cfg.publicUrl.startsWith("https://");

const gh = new GitHub(cfg);
const claims = new TtlMap<Grant>(60_000);
const whoIs = new TtlMap<string>(10 * 60_000);
const postSeen = new TtlMap<boolean>(10 * 60_000);
const limits = {
  login: new RateLimit(30, 10 * 60_000),
  read: new RateLimit(120, 60_000),
  open: new RateLimit(30, 60 * 60_000),
};

function ipOf(req: IncomingMessage): string {
  const fwd = behindProxy ? String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim() : "";
  return fwd || req.socket.remoteAddress || "?";
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    "content-type": typeof body === "string" ? "text/html; charset=utf-8" : "application/json; charset=utf-8",
    "x-content-type-options": "nosniff",
    ...headers,
  });
  res.end(text);
}

/** 读者能看懂的错：说发生了什么、能怎么办。 */
const oops = (res: ServerResponse, status: number, error: string, h: Record<string, string> = {}) => send(res, status, { error }, h);

/** 送来的请求本身不对（不是 GitHub 那边的错）：原样把这句话告诉读者。 */
class Refuse extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += c.length;
    if (size > 16 * 1024) throw new Refuse("送来的东西太大了", 413);
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "null");
  } catch {
    throw new Refuse("送来的不是 JSON", 400);
  }
}

async function postExists(post: string): Promise<boolean> {
  if (!checkPosts) return true;
  const now = Date.now();
  const known = postSeen.get(post, now);
  if (known !== undefined) return known;
  const res = await fetch(`${site}/posts/${post}/`, { method: "HEAD", signal: AbortSignal.timeout(10_000) }).catch(() => null);
  const ok = !!res?.ok;
  // 不在的只记一会儿：刚发布的文章过一分钟就能评论。
  postSeen.set(post, ok, ok ? now : now - 9 * 60_000);
  return ok;
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", cfg.publicUrl);
  const ip = ipOf(req);
  const now = Date.now();
  const origin = allowOrigin(req.headers.origin, origins);
  const cors: Record<string, string> = origin
    ? {
        "access-control-allow-origin": origin,
        "access-control-allow-headers": "authorization, content-type",
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-max-age": "600",
        vary: "Origin",
      }
    : { vary: "Origin" };

  if (req.method === "OPTIONS") {
    res.writeHead(origin ? 204 : 403, cors);
    res.end();
    return;
  }

  if (req.method === "GET" && url.pathname === "/health") return send(res, 200, { ok: true });

  if (req.method === "GET" && url.pathname === "/login") {
    const back = safeReturn(url.searchParams.get("return"), origins);
    if (!back) return send(res, 400, callbackPage({ origin: site, back: site, error: "不知道登录完要回到哪篇文章" }));
    if (!limits.login.hit(ip, now)) return send(res, 429, callbackPage({ origin: site, back, error: "登录点得太频繁了，过几分钟再试" }));
    const state = randomBytes(16).toString("base64url");
    res.writeHead(302, {
      location: gh.authorizeUrl(state),
      "set-cookie": `cl_state=${state}|${encodeURIComponent(back)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${secureCookie ? "; Secure" : ""}`,
      "cache-control": "no-store",
    });
    res.end();
    return;
  }

  if (req.method === "GET" && url.pathname === "/callback") {
    const raw = parseCookies(req.headers.cookie).cl_state ?? "";
    const bar = raw.indexOf("|");
    const state = bar < 0 ? "" : raw.slice(0, bar);
    const back = safeReturn(bar < 0 ? "" : raw.slice(bar + 1), origins) ?? site;
    const page = (o: { grant?: Grant; code?: string; error?: string }) =>
      send(res, o.error ? 400 : 200, callbackPage({ origin: new URL(back).origin, back, ...o }), {
        "cache-control": "no-store",
        "set-cookie": `cl_state=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureCookie ? "; Secure" : ""}`,
      });
    if (url.searchParams.get("error")) return page({ error: "在 GitHub 上取消了授权" });
    const code = url.searchParams.get("code");
    if (!state || !code || url.searchParams.get("state") !== state) return page({ error: "这次登录过期了，回到文章再点一次登录" });
    const grant = await gh.exchange(code);
    if (typeof grant === "string") return page({ error: `GitHub 没给令牌（${grant}），回到文章再点一次登录` });
    const claim = randomBytes(24).toString("base64url");
    claims.set(claim, grant, now);
    return page({ grant, code: claim });
  }

  if (req.method === "POST" && url.pathname === "/claim") {
    if (!origin) return oops(res, 403, "这个网页不能来换令牌", cors);
    if (!limits.login.hit(ip, now)) return oops(res, 429, "试得太频繁了，过几分钟再登录", cors);
    const body = (await readJson(req)) as { code?: unknown } | null;
    const grant = typeof body?.code === "string" ? claims.take(body.code, now) : undefined;
    if (!grant) return oops(res, 404, "这个登录码用过了或过期了，再登录一次", cors);
    return send(res, 200, grant, { ...cors, "cache-control": "no-store" });
  }

  if (req.method === "POST" && url.pathname === "/refresh") {
    if (!origin) return oops(res, 403, "这个网页不能来换令牌", cors);
    if (!limits.login.hit(ip, now)) return oops(res, 429, "试得太频繁了，过几分钟再登录", cors);
    const body = (await readJson(req)) as { refresh?: unknown } | null;
    if (typeof body?.refresh !== "string" || !body.refresh) return oops(res, 400, "没带续期令牌", cors);
    const grant = await gh.refresh(body.refresh);
    if (typeof grant === "string") return oops(res, 401, "登录过期了，再登录一次", cors);
    return send(res, 200, grant, { ...cors, "cache-control": "no-store" });
  }

  if (url.pathname === "/threads" && req.method === "GET") {
    if (!limits.read.hit(ip, now)) return oops(res, 429, "读得太频繁了，过一会儿再看", cors);
    const ref = checkRef({ kind: "post", post: url.searchParams.get("post") });
    if (typeof ref === "string") return oops(res, 400, ref, cors);
    return send(res, 200, await gh.forPost(ref.post), { ...cors, "cache-control": "public, max-age=15" });
  }

  if (url.pathname === "/threads" && req.method === "POST") {
    if (!origin) return oops(res, 403, "这个网页不能来开帖子", cors);
    const token = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization ?? ""))?.[1];
    if (!token) return oops(res, 401, "先用 GitHub 登录", cors);
    let login = whoIs.get(token, now);
    if (!login) {
      const v = await gh.viewer(token);
      if (!v) return oops(res, 401, "登录过期了，再登录一次", cors);
      login = v.login;
      whoIs.set(token, login, now);
    }
    if (!limits.open.hit(login, now) || !limits.open.hit(`ip:${ip}`, now)) return oops(res, 429, "开得太频繁了，过一会儿再试", cors);
    const ref = checkRef(await readJson(req));
    if (typeof ref === "string") return oops(res, 400, ref, cors);
    if (!(await postExists(ref.post))) return oops(res, 404, "博客上没有这篇文章", cors);
    const t = await gh.ensure(ref);
    return send(res, 200, { id: t.id, number: t.number, url: t.url, key: t.key }, cors);
  }

  return oops(res, 404, "没有这个地址", cors);
}

createServer((req, res) => {
  handle(req, res).catch((e) => {
    const origin = allowOrigin(req.headers.origin, origins);
    const cors: Record<string, string> = origin ? { "access-control-allow-origin": origin, vary: "Origin" } : {};
    if (res.headersSent) return res.end();
    if (e instanceof Refuse) return oops(res, e.status, e.message, cors);
    // GitHub 那边的错（连不上、令牌不对、App 没装好）和服务自己的错：细节只记在日志里，读者看到一句能做什么。
    console.error(new Date().toISOString(), req.method, req.url, e);
    if (e instanceof GitHubError) return oops(res, 502, "GitHub 那边出错了，过一会儿再试", cors);
    oops(res, 500, "评论服务出错了，过一会儿再试", cors);
  });
}).listen(port, () => {
  console.log(`评论登录服务在 :${port}，博客 ${site}，仓库 ${owner}/${repo}，分类「${cfg.category}」`);
});
