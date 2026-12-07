// 博客评论的登录服务。博客在 GitHub Pages 上，只能发现成的文件；读者用 GitHub 登录、换令牌这一步要一把不能
// 放进网页的密钥，所以放在这里。评论在博客仓库的 GitHub Discussions 里，这里不存；喜欢不用登录，这里记数（likes.ts）。
//
//   GET  /login?return=<文章网址>   带读者去 GitHub 授权（文章页开一个小窗口打开它）
//   GET  /callback                  GitHub 送回来：换令牌，交给文章页
//   POST /claim     {code}           整页跳回来的（小窗口被拦了）：拿一次性的码换令牌
//   POST /refresh   {refresh}        令牌过期了换新的
//   GET  /threads?post=<id>          一篇文章的帖子和评论（没登录的读者看的；记 30 秒）
//   POST /threads   {帖子描述}       找到或开一个帖子（要带读者的令牌）：第一次评论之前
//   GET  /likes?post=<id>&reader=<记号>   一篇文章上的喜欢，和这个浏览器喜欢过哪些（不用登录）
//   POST /likes     {post, key, on, reader, ref?}   喜欢或取消（不用登录），回这样东西现在几个人喜欢
//   GET  /health
//
// 配置见 .env.example。没有依赖，Node 24 直接跑：node server/comments/main.ts

import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { checkLike, checkRef, isReader } from "../../src/lib/thread.ts";
import { GitHub, GitHubError, type Config } from "./github.ts";
import { Likes } from "./likes.ts";
import { allowOrigin, callbackPage, ipKey, pageText, parseCookies, RateLimit, safeReturn, TtlMap, type Grant } from "./logic.ts";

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
/** 开帖子之前问一下博客：这篇文章在不在，引的那句话在不在文章里（本地写新文章、还没发布时可以关掉）。 */
const checkPosts = process.env.CHECK_POSTS !== "0";
const secureCookie = cfg.publicUrl.startsWith("https://");

const gh = new GitHub(cfg);
/** 喜欢存在哪：Docker 里是挂了卷的 /app/data（compose.yaml）。 */
const likesFile = process.env.LIKES_DB ?? "data/likes.db";
mkdirSync(dirname(likesFile), { recursive: true });
const likes = new Likes(likesFile);
const claims = new TtlMap<Grant>(60_000);
/** 用过的登录（state → 回到哪）：后退回到 GitHub、又被送回来时认得出，安静地回文章。 */
const used = new TtlMap<string>(30 * 60_000);
const whoIs = new TtlMap<string>(10 * 60_000);
const postSeen = new TtlMap<string | null>(10 * 60_000);
/** 一篇文章下面的评论、回复的 id（记一分钟）：喜欢一条评论之前核对它确实在这篇文章下面，编出来的键进不了库。 */
const commentIds = new TtlMap<Set<string>>(60_000);

async function commentsOf(post: string): Promise<Set<string>> {
  const now = Date.now();
  const known = commentIds.get(post, now);
  if (known) return known;
  const t = await gh.forPost(post);
  const ids = new Set<string>();
  for (const th of [...(t.post ? [t.post] : []), ...t.quotes]) {
    for (const c of th.comments) {
      ids.add(c.id);
      for (const r of c.replies) ids.add(r.id);
    }
  }
  commentIds.set(post, ids, now);
  return ids;
}
const limits = {
  login: new RateLimit(30, 10 * 60_000),
  read: new RateLimit(120, 60_000),
  open: new RateLimit(30, 60 * 60_000),
  // 喜欢不用登录，只能按 IP 和浏览器的记号挡刷数：正常读者十分钟点不了这么多下。
  like: new RateLimit(120, 10 * 60_000),
  likeReader: new RateLimit(60, 10 * 60_000),
  // 记号是浏览器自己送来的，脚本每次换一个新的就绕过上面那道：同一个地址对同一样东西一天最多算这么多个新的喜欢。
  // 给得宽一点：校园网、公司网一个地址后面是很多真读者。只在内存里记，不存 IP。
  likeKey: new RateLimit(20, 24 * 60 * 60_000),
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

/**
 * 文章页的字（pageText），文章不在返回 null。记十分钟；不在的只记一分钟：刚发布的文章过一会儿就能评论。
 * 连不上博客时抛出去（读者看到「过一会儿再试」），不当成文章不在。
 */
async function postText(post: string): Promise<string | null> {
  const now = Date.now();
  const known = postSeen.get(post, now);
  if (known !== undefined) return known;
  const res = await fetch(`${site}/posts/${post}/`, { signal: AbortSignal.timeout(10_000) });
  const text = res.ok ? pageText(await res.text()) : res.status === 404 ? null : undefined;
  if (text === undefined) throw new GitHubError(`博客回了 ${res.status}`, 502);
  postSeen.set(post, text, text === null ? now - 9 * 60_000 : now);
  return text;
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
    if (!limits.login.hit(ip, now)) return send(res, 429, callbackPage({ origin: new URL(back).origin, back, sure: true, error: "登录点得太频繁了，过几分钟再试" }));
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
    const asked = url.searchParams.get("state") ?? "";
    // 后退回到了已经用过的这次登录（GitHub 记得授权过，又直接送回来）：安静地回到文章，那边已经是登录好的。
    const usedBack = asked && asked !== state ? used.get(asked, now) : undefined;
    const fromCookie = safeReturn(bar < 0 ? "" : raw.slice(bar + 1), origins);
    const back = usedBack ?? fromCookie ?? site;
    const page = (o: { grant?: Grant; code?: string; error?: string }) =>
      send(res, o.error ? 400 : 200, callbackPage({ origin: new URL(back).origin, back, sure: !!(usedBack ?? fromCookie), ...o }), {
        "cache-control": "no-store",
        "set-cookie": `cl_state=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureCookie ? "; Secure" : ""}`,
      });
    if (usedBack) return page({});
    if (url.searchParams.get("error")) return page({ error: "在 GitHub 上取消了授权" });
    const code = url.searchParams.get("code");
    if (!state || !code || asked !== state) return page({ error: "这次登录过期了，再点一次登录" });
    used.set(state, back, now);
    // 连不上 GitHub、GitHub 报错：也在这一页（和交回文章页）说，不让小窗口里出现一段 JSON。
    const grant = await gh.exchange(code).catch((e) => {
      console.error(new Date().toISOString(), "换令牌时出错", e);
      return "连不上 GitHub";
    });
    if (typeof grant === "string") return page({ error: `${grant}，再点一次登录` });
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
    if (checkPosts) {
      const text = await postText(ref.post);
      if (text === null) return oops(res, 404, "博客上没有这篇文章", cors);
      if (ref.kind === "quote" && !text.includes(ref.quote.replace(/\s+/g, ""))) return oops(res, 409, "文章里找不到这句话，可能刚改过，刷新一下再试", cors);
    }
    const t = await gh.ensure(ref);
    return send(res, 200, { id: t.id, number: t.number, url: t.url, key: t.key }, cors);
  }

  if (url.pathname === "/likes" && req.method === "GET") {
    if (!limits.read.hit(ip, now)) return oops(res, 429, "读得太频繁了，过一会儿再看", cors);
    const ref = checkRef({ kind: "post", post: url.searchParams.get("post") });
    if (typeof ref === "string") return oops(res, 400, ref, cors);
    const reader = url.searchParams.get("reader");
    return send(res, 200, likes.forPost(ref.post, isReader(reader) ? reader : undefined), { ...cors, "cache-control": "no-store" });
  }

  if (url.pathname === "/likes" && req.method === "POST") {
    if (!origin) return oops(res, 403, "这个网页不能来点喜欢", cors);
    const ask = checkLike(await readJson(req));
    if (typeof ask === "string") return oops(res, 400, ask, cors);
    // 按地址限频时 IPv6 按 /64 算（换着末尾的地址绕不过去）。
    const where = ipKey(ip);
    if (!limits.like.hit(where, now) || !limits.likeReader.hit(ask.reader, now)) return oops(res, 429, "点得太频繁了，过一会儿再点", cors);
    // 喜欢一条评论：核对它确实在这篇文章下面（问 GitHub，记一分钟；放在按地址限频之后，不能拿来刷 GitHub）。
    if (ask.on && ask.key.startsWith("c:") && !(await commentsOf(ask.post)).has(ask.key.slice(2))) return oops(res, 404, "这条评论找不到了，刷新一下再试", cors);
    // 只有真要多一个喜欢时才扣（同一个人来回点不占这个网络里别人的额度）。
    const fresh = ask.on && !likes.has(ask.key, ask.reader);
    if (fresh && !limits.likeKey.hit(`${where} ${ask.key}`, now)) return oops(res, 429, "今天从你这个网络点这里的喜欢太多了，明天再试", cors);
    // 喜欢的那篇文章、那一句在不在博客上（和开帖子一样）；取消不用查：没有的东西取消了也什么都不变。
    // 前后文也核对：核对上的才能更新存着的那一份（likes.ts）。不查博客时（本地）当核对过。
    let sure = !checkPosts;
    if (ask.on && checkPosts) {
      const text = await postText(ask.post);
      if (text === null) return oops(res, 404, "博客上没有这篇文章", cors);
      if (ask.ref && !text.includes(ask.ref.quote.replace(/\s+/g, ""))) return oops(res, 409, "文章里找不到这句话，可能刚改过，刷新一下再试", cors);
      sure = !!ask.ref && text.includes(`${ask.ref.prefix}${ask.ref.quote}${ask.ref.suffix}`.replace(/\s+/g, ""));
    }
    const n = likes.set(ask.post, ask.key, ask.reader, ask.on, now, ask.ref, sure);
    return send(res, 200, { n }, { ...cors, "cache-control": "no-store" });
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
