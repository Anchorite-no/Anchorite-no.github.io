// 登录服务的每一个地址做什么（地址的清单在 main.ts 开头）。main.ts 读配置、起服务，把要用的东西交进来；
// 这里管一次请求：认来源、限频、核对送来的东西、去问 GitHub 或查喜欢的库、回答。

import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { checkLike, checkRef, isReader } from "../../src/lib/thread.ts";
import { GitHubError, type GitHub } from "./github.ts";
import type { Likes } from "./likes.ts";
import { allowOrigin, callbackPage, ipKey, pageText, parseCookies, RateLimit, safeReturn, TtlMap, type Grant } from "./logic.ts";

export interface App {
  /** 博客的地址。 */
  site: string;
  /** 这个服务自己对外的地址。 */
  publicUrl: string;
  /** 能来调的网页：博客自己，加上本地开发的地址。 */
  origins: readonly string[];
  /** 在 Nginx / Caddy 后面：读者的地址看 X-Forwarded-For。 */
  behindProxy: boolean;
  /** 开帖子、点喜欢之前问一下博客：这篇文章在不在，引的那句话在不在文章里（本地写新文章、还没发布时可以关掉）。 */
  checkPosts: boolean;
  gh: GitHub;
  likes: Likes;
}

const MIN = 60_000;

/** 各样东西记多久（毫秒）。 */
const KEEP = {
  /** 登录完交给文章页的一次性的码。 */
  claim: MIN,
  /** 用过的登录（state → 回到哪）：后退回到 GitHub、又被送回来时认得出，安静地回文章。 */
  used: 30 * MIN,
  /** 读者的令牌是谁的。 */
  who: 10 * MIN,
  /** 文章页的字。文章不在的只记一分钟：刚发布的文章过一会儿就能评论。 */
  post: 10 * MIN,
  postMissing: MIN,
  /** 一条评论在哪篇文章下面。查不到的只记十秒：刚发的评论 GitHub 那边可能还没好。 */
  comment: 10 * MIN,
  commentMissing: 10_000,
};

/** 送来的 JSON 最多这么大（字节）。 */
const BODY_MAX = 16 * 1024;

/** 一次请求。 */
interface Ask {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  /** 读者的地址。 */
  ip: string;
  now: number;
  /** 来调的网页：认得的是它的来源，不认得是 null。 */
  origin: string | null;
  /** 回答里带的 CORS 头。 */
  cors: Record<string, string>;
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
    if (size > BODY_MAX) throw new Refuse("送来的东西太大了", 413);
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "null");
  } catch {
    throw new Refuse("送来的不是 JSON", 400);
  }
}

/** 接请求的那个函数（交给 createServer）。缓存和限频的表都在它里面，一个服务一份。 */
export function serve(app: App): (req: IncomingMessage, res: ServerResponse) => void {
  const { site, origins, gh, likes } = app;
  const secure = app.publicUrl.startsWith("https://") ? "; Secure" : "";
  const claims = new TtlMap<Grant>(KEEP.claim);
  const used = new TtlMap<string>(KEEP.used);
  const whoIs = new TtlMap<string>(KEEP.who);
  const postSeen = new TtlMap<string | null>(KEEP.post);
  const commentHome = new TtlMap<string | null>(KEEP.comment);
  const limits = {
    login: new RateLimit(30, 10 * MIN),
    read: new RateLimit(120, MIN),
    open: new RateLimit(30, 60 * MIN),
    // 喜欢不用登录，只能按 IP 和浏览器的记号挡刷数：正常读者十分钟点不了这么多下。
    like: new RateLimit(120, 10 * MIN),
    likeReader: new RateLimit(60, 10 * MIN),
    // 记号是浏览器自己送来的，脚本每次换一个新的就绕过上面那道：同一个地址对同一样东西一天最多算这么多个新的喜欢。
    // 给得宽一点：校园网、公司网一个地址后面是很多真读者。只在内存里记，不存 IP。
    likeKey: new RateLimit(20, 24 * 60 * MIN),
  };

  function ipOf(req: IncomingMessage): string {
    const fwd = app.behindProxy ? String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim() : "";
    return fwd || req.socket.remoteAddress || "?";
  }

  /**
   * 一条评论是不是在这篇文章下面。喜欢一条评论之前核对，编出来的键进不了库。不看评论列表：列表有缓存、只取前几十条，
   * 刚发的、靠后的回复都不在里面。
   */
  async function commentIn(id: string, post: string): Promise<boolean> {
    const now = Date.now();
    let home = commentHome.get(id, now);
    if (home === undefined) {
      home = await gh.commentPost(id);
      commentHome.set(id, home, now, home === null ? KEEP.commentMissing : KEEP.comment);
    }
    return home === post;
  }

  /**
   * 文章页的字（pageText），文章不在返回 null。连不上博客时抛出去（读者看到「过一会儿再试」），不当成文章不在。
   */
  async function postText(post: string): Promise<string | null> {
    const now = Date.now();
    const known = postSeen.get(post, now);
    if (known !== undefined) return known;
    const res = await fetch(`${site}/posts/${post}/`, { signal: AbortSignal.timeout(10_000) });
    const text = res.ok ? pageText(await res.text()) : res.status === 404 ? null : undefined;
    if (text === undefined) throw new GitHubError(`博客回了 ${res.status}`, 502);
    postSeen.set(post, text, now, text === null ? KEEP.postMissing : KEEP.post);
    return text;
  }

  // ---- 登录 ----

  /** 带读者去 GitHub 授权；回到哪篇文章记在 cookie 里。 */
  function login({ res, url, ip, now }: Ask): void {
    const back = safeReturn(url.searchParams.get("return"), origins);
    if (!back) return send(res, 400, callbackPage({ origin: site, back: site, error: "不知道登录完要回到哪篇文章" }));
    if (!limits.login.hit(ip, now)) return send(res, 429, callbackPage({ origin: new URL(back).origin, back, sure: true, error: "登录点得太频繁了，过几分钟再试" }));
    const state = randomBytes(16).toString("base64url");
    res.writeHead(302, {
      location: gh.authorizeUrl(state),
      "set-cookie": `cl_state=${state}|${encodeURIComponent(back)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${secure}`,
      "cache-control": "no-store",
    });
    res.end();
  }

  /** GitHub 送回来：换令牌，交给文章页。 */
  async function callback({ req, res, url, now }: Ask): Promise<void> {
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
        "set-cookie": `cl_state=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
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

  /** 整页跳回来的（小窗口被拦了）：拿一次性的码换令牌。 */
  async function claim({ req, res, ip, now, origin, cors }: Ask): Promise<void> {
    if (!origin) return oops(res, 403, "这个网页不能来换令牌", cors);
    if (!limits.login.hit(ip, now)) return oops(res, 429, "试得太频繁了，过几分钟再登录", cors);
    const body = (await readJson(req)) as { code?: unknown } | null;
    const grant = typeof body?.code === "string" ? claims.take(body.code, now) : undefined;
    if (!grant) return oops(res, 404, "这个登录码用过了或过期了，再登录一次", cors);
    return send(res, 200, grant, { ...cors, "cache-control": "no-store" });
  }

  /** 令牌过期了换新的。 */
  async function refresh({ req, res, ip, now, origin, cors }: Ask): Promise<void> {
    if (!origin) return oops(res, 403, "这个网页不能来换令牌", cors);
    if (!limits.login.hit(ip, now)) return oops(res, 429, "试得太频繁了，过几分钟再登录", cors);
    const body = (await readJson(req)) as { refresh?: unknown } | null;
    if (typeof body?.refresh !== "string" || !body.refresh) return oops(res, 400, "没带续期令牌", cors);
    const grant = await gh.refresh(body.refresh);
    if (typeof grant === "string") return oops(res, 401, "登录过期了，再登录一次", cors);
    return send(res, 200, grant, { ...cors, "cache-control": "no-store" });
  }

  // ---- 帖子 ----

  /** 一篇文章的帖子和评论（没登录的读者看的）。 */
  async function readThreads({ res, url, ip, now, cors }: Ask): Promise<void> {
    if (!limits.read.hit(ip, now)) return oops(res, 429, "读得太频繁了，过一会儿再看", cors);
    const ref = checkRef({ kind: "post", post: url.searchParams.get("post") });
    if (typeof ref === "string") return oops(res, 400, ref, cors);
    return send(res, 200, await gh.forPost(ref.post), { ...cors, "cache-control": "public, max-age=15" });
  }

  /** 找到或开一个帖子（要带读者的令牌）：第一次评论之前。 */
  async function openThread({ req, res, ip, now, origin, cors }: Ask): Promise<void> {
    if (!origin) return oops(res, 403, "这个网页不能来开帖子", cors);
    const token = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization ?? ""))?.[1];
    if (!token) return oops(res, 401, "先用 GitHub 登录", cors);
    let who = whoIs.get(token, now);
    if (!who) {
      const v = await gh.viewer(token);
      if (!v) return oops(res, 401, "登录过期了，再登录一次", cors);
      who = v.login;
      whoIs.set(token, who, now);
    }
    if (!limits.open.hit(who, now) || !limits.open.hit(`ip:${ip}`, now)) return oops(res, 429, "开得太频繁了，过一会儿再试", cors);
    const ref = checkRef(await readJson(req));
    if (typeof ref === "string") return oops(res, 400, ref, cors);
    if (app.checkPosts) {
      const text = await postText(ref.post);
      if (text === null) return oops(res, 404, "博客上没有这篇文章", cors);
      if (ref.kind === "quote" && !text.includes(ref.quote.replace(/\s+/g, ""))) return oops(res, 409, "文章里找不到这句话，可能刚改过，刷新一下再试", cors);
    }
    const t = await gh.ensure(ref);
    return send(res, 200, { id: t.id, number: t.number, url: t.url, key: t.key }, cors);
  }

  // ---- 喜欢 ----

  /** 一篇文章上的喜欢，和这个浏览器喜欢过哪些（不用登录）。 */
  function readLikes({ res, url, ip, now, cors }: Ask): void {
    if (!limits.read.hit(ip, now)) return oops(res, 429, "读得太频繁了，过一会儿再看", cors);
    const ref = checkRef({ kind: "post", post: url.searchParams.get("post") });
    if (typeof ref === "string") return oops(res, 400, ref, cors);
    const reader = url.searchParams.get("reader");
    return send(res, 200, likes.forPost(ref.post, isReader(reader) ? reader : undefined), { ...cors, "cache-control": "no-store" });
  }

  /** 喜欢或取消（不用登录），回这样东西现在几个人喜欢。 */
  async function setLike({ req, res, ip, now, origin, cors }: Ask): Promise<void> {
    if (!origin) return oops(res, 403, "这个网页不能来点喜欢", cors);
    const ask = checkLike(await readJson(req));
    if (typeof ask === "string") return oops(res, 400, ask, cors);
    // 按地址限频时 IPv6 按 /64 算（换着末尾的地址绕不过去）。
    const where = ipKey(ip);
    if (!limits.like.hit(where, now) || !limits.likeReader.hit(ask.reader, now)) return oops(res, 429, "点得太频繁了，过一会儿再点", cors);
    // 喜欢一条评论：核对它确实在这篇文章下面（问 GitHub，见 commentIn；放在按地址限频之后，不能拿来刷 GitHub）。
    if (ask.on && ask.key.startsWith("c:") && !(await commentIn(ask.key.slice(2), ask.post))) return oops(res, 404, "这条评论找不到了，可能刚被删掉，刷新一下看看", cors);
    // 只有真要多一个喜欢时才扣（同一个人来回点不占这个网络里别人的额度）。
    const fresh = ask.on && !likes.has(ask.key, ask.reader);
    if (fresh && !limits.likeKey.hit(`${where} ${ask.key}`, now)) return oops(res, 429, "今天从你这个网络点这里的喜欢太多了，明天再试", cors);
    // 喜欢的那篇文章、那一句在不在博客上（和开帖子一样）；取消不用查：没有的东西取消了也什么都不变。
    // 前后文也核对：核对上的才能更新存着的那一份（likes.ts）。不查博客时（本地）当核对过。
    let sure = !app.checkPosts;
    if (ask.on && app.checkPosts) {
      const text = await postText(ask.post);
      if (text === null) return oops(res, 404, "博客上没有这篇文章", cors);
      if (ask.ref && !text.includes(ask.ref.quote.replace(/\s+/g, ""))) return oops(res, 409, "文章里找不到这句话，可能刚改过，刷新一下再试", cors);
      sure = !!ask.ref && text.includes(`${ask.ref.prefix}${ask.ref.quote}${ask.ref.suffix}`.replace(/\s+/g, ""));
    }
    const n = likes.set(ask.post, ask.key, ask.reader, ask.on, now, ask.ref, sure);
    return send(res, 200, { n }, { ...cors, "cache-control": "no-store" });
  }

  /** 方法和地址 → 做什么。加一个地址：这里加一行，main.ts 开头的清单里加一行。 */
  const routes = new Map<string, (a: Ask) => void | Promise<void>>([
    ["GET /health", ({ res }) => send(res, 200, { ok: true })],
    ["GET /login", login],
    ["GET /callback", callback],
    ["POST /claim", claim],
    ["POST /refresh", refresh],
    ["GET /threads", readThreads],
    ["POST /threads", openThread],
    ["GET /likes", readLikes],
    ["POST /likes", setLike],
  ]);

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", app.publicUrl);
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
    const route = routes.get(`${req.method} ${url.pathname}`);
    if (!route) return oops(res, 404, "没有这个地址", cors);
    return route({ req, res, url, ip: ipOf(req), now: Date.now(), origin, cors });
  }

  return (req, res) => {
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
  };
}
