// 评论的数据：读帖子、登录、开帖子、发评论、喜欢。
//
// 真的那一套：读和开帖子找登录服务（server/comments）；发评论、回复由浏览器拿着读者自己的令牌直接去 GitHub。
// 喜欢不用登录，也找登录服务（它记数，src/lib/thread.ts 的 LikeSet）：认的是这个浏览器自己生成的记号（readerId）。
// 开发时把登录服务的地址设成空（PUBLIC_COMMENTS_URL=，见 src/config.ts）：用一套假的，存在这个浏览器里，登录一点就成，
// 好在本地把界面全走一遍（慢一点回来，看得见「正在……」的样子；localStorage 里 anchorite-comments-fake-fail 设成 1，
// 每次都失败，看出错的样子；设成 likes，只有读喜欢失败；设成 login，发评论时像登录早就过期了一样：登录被扔掉、说登录过期了）。
// 正式的站上地址设成空：不开评论（没有入口，正文照常）。不设就用线上那个服务。

import { COMMENTS_SERVICE } from "../../config.ts";
import type { Author, Comment, Grant, LikeSet, PostThreads, QuoteThread, Thread, ThreadRef } from "../../lib/thread.ts";
import {
  checkLike,
  checkRef,
  COMMENT_FIELDS,
  emptyThread,
  isAuthor,
  isGitHubComment,
  isGrant,
  isLikeSet,
  isPostThreads,
  isThread,
  LOGIN_HASH,
  LOGIN_MESSAGE,
  threadKey,
  toComment,
} from "../../lib/thread.ts";
import { refreshGone, tokenFresh } from "./token.ts";

/** 登录的人。 */
export type Me = Author;

/** 连评论服务、GitHub，等多久（毫秒）。 */
const FETCH_TIMEOUT = 15_000;

/**
 * 出错的种类：network 连不上（能重试）；login 要（重新）登录；cancel 读者自己把登录窗口关了（不算错，回到原样）；
 * refused 送去的东西不对（说原因）。message 都是能直接给读者看的话。
 */
export class ApiError extends Error {
  readonly kind: "network" | "login" | "cancel" | "refused";
  constructor(message: string, kind: ApiError["kind"]) {
    super(message);
    this.kind = kind;
  }
}

export interface Api {
  load(post: string): Promise<PostThreads>;
  me(): Me | null;
  /** 登录。小窗口被拦时整页去登录：这个 Promise 不会回来，回来时页面带着 #comments-login，见 resume。 */
  login(): Promise<Me>;
  logout(): void;
  /** 整页登录回来时接上；没有要接的返回 null。 */
  resume(): Promise<Me | null>;
  /** 一篇文章上的喜欢，和这个浏览器喜欢过哪些（不用登录）。 */
  likes(post: string): Promise<LikeSet>;
  ensure(ref: ThreadRef): Promise<Thread>;
  /** html：编辑器渲染好的样子（假的拿它显示；真的不用，GitHub 自己按 Markdown 渲染）。 */
  comment(threadId: string, body: string, replyTo?: string, html?: string): Promise<Comment>;
  /** 喜欢或取消（不用登录）：key 见 src/lib/thread.ts；一句话带着它的描述。返回这样东西现在几个人喜欢。 */
  like(post: string, key: string, on: boolean, ref?: QuoteThread): Promise<number>;
}

const READER = "anchorite-reader";
let memoryReader = "";

/**
 * 这个浏览器的记号：第一次点喜欢时生成 16 个随机字节，存在本机，之后一直用它（喜欢认它，不认人）。只是读的时候不生成
 * （`make` 为假，没有就返回空串）：没点过喜欢的读者，读文章时不带任何记号，服务认不出谁读过哪些文章。
 * 存不了（隐私模式、关了存储）就只在这一页用：照样能点，刷新以后认不出点过。
 */
function readerId(make: boolean): string {
  const fresh = () => {
    const b = crypto.getRandomValues(new Uint8Array(16));
    return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  };
  try {
    let id = localStorage.getItem(READER) ?? memoryReader;
    if (!id && make) {
      id = fresh();
      localStorage.setItem(READER, id);
    }
    return id;
  } catch {
    if (make) memoryReader ||= fresh();
    return memoryReader;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 本机存着的一份：存储用不了、JSON 坏了、形状不对（旧版本留下的、被改坏了），都当成没有。 */
function readStored<T>(key: string, ok: (x: unknown) => x is T): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    const x: unknown = JSON.parse(raw);
    return ok(x) ? x : null;
  } catch {
    return null;
  }
}

/** 评论服务回来的东西形状不对：当成服务出错了，和 5xx 一样能重试。 */
function served<T>(x: unknown, ok: (v: unknown) => v is T): T {
  if (!ok(x)) throw new ApiError("评论服务出错了", "network");
  return x;
}

/** 出错时回答里带的那句话（登录服务给的是 { error }）；没有、不是字符串就是 null。 */
function errorOf(body: unknown): string | null {
  const e = typeof body === "object" && body !== null ? (body as { error?: unknown }).error : undefined;
  return typeof e === "string" ? e : null;
}

// ---------------------------------------------------------------- 假的

interface FakeStore {
  threads: Thread[];
  /** 喜欢：每样东西几个人、被喜欢过的句子、这个浏览器喜欢过哪些。 */
  counts?: Record<string, number>;
  quotes?: QuoteThread[];
  mine: string[];
}

function isFakeStore(x: unknown): x is FakeStore {
  if (typeof x !== "object" || x === null) return false;
  const s = x as { threads?: unknown; counts?: unknown; quotes?: unknown; mine?: unknown };
  return Array.isArray(s.threads) && s.threads.every(isThread) && isLikeSet({ counts: s.counts ?? {}, quotes: s.quotes ?? [], mine: s.mine });
}

class Fake implements Api {
  private post = "";
  private who: Me | null = null;

  constructor() {
    this.who = readStored("anchorite-comments-fake-me", isAuthor);
  }

  private key(post: string): string {
    return `anchorite-comments-fake:${post}`;
  }

  private read(): FakeStore {
    return readStored(this.key(this.post), isFakeStore) ?? { threads: [], mine: [] };
  }

  private write(s: FakeStore): void {
    localStorage.setItem(this.key(this.post), JSON.stringify(s));
  }

  private async wait(what = ""): Promise<void> {
    await sleep(350 + Math.random() * 300);
    const fail = localStorage.getItem("anchorite-comments-fake-fail");
    if (fail === "1" || (what && fail === what)) throw new ApiError("连不上评论服务", "network");
  }

  async load(post: string): Promise<PostThreads> {
    this.post = post;
    await this.wait();
    const all = this.read().threads;
    return { post: all.find((t) => t.ref.kind === "post") ?? null, quotes: all.filter((t) => t.ref.kind === "quote") };
  }

  me(): Me | null {
    return this.who;
  }

  async login(): Promise<Me> {
    await sleep(500);
    this.who = { login: "you", avatar: "", url: "https://github.com/" };
    localStorage.setItem("anchorite-comments-fake-me", JSON.stringify(this.who));
    return this.who;
  }

  logout(): void {
    this.who = null;
    localStorage.removeItem("anchorite-comments-fake-me");
  }

  async resume(): Promise<Me | null> {
    return null;
  }

  async likes(post: string): Promise<LikeSet> {
    this.post = post;
    await this.wait("likes");
    const s = this.read();
    const counts = s.counts ?? {};
    return { counts, quotes: (s.quotes ?? []).filter((q) => counts[threadKey(q)]), mine: s.mine.filter((k) => counts[k]) };
  }

  async ensure(ref: ThreadRef): Promise<Thread> {
    await this.wait();
    const s = this.read();
    const key = threadKey(ref);
    let t = s.threads.find((x) => x.key === key);
    if (!t) {
      t = emptyThread(key, ref, { id: `D_${Math.random().toString(36).slice(2)}`, number: s.threads.length + 1, url: "https://github.com/" });
      s.threads.push(t);
      this.write(s);
    }
    return t;
  }

  async comment(threadId: string, body: string, replyTo?: string, rendered?: string): Promise<Comment> {
    await this.wait();
    if (localStorage.getItem("anchorite-comments-fake-fail") === "login") {
      this.logout();
      throw new ApiError("登录过期了", "login");
    }
    const s = this.read();
    const t = s.threads.find((x) => x.id === threadId);
    if (!t) throw new ApiError("这个帖子不见了", "refused");
    const esc = body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const c: Comment = {
      id: `C_${Math.random().toString(36).slice(2)}`,
      url: "https://github.com/",
      author: { login: this.who?.login ?? "you", avatar: "", url: "https://github.com/" },
      owner: false,
      createdAt: new Date().toISOString(),
      html:
        rendered ??
        esc
          .split(/\n{2,}/)
          .map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`)
          .join(""),
      minimized: false,
      replyCount: 0,
      replies: [],
    };
    const parent = replyTo ? t.comments.find((x) => x.id === replyTo) : undefined;
    if (parent) {
      parent.replies.push(c);
      parent.replyCount++;
    } else {
      t.comments.push(c);
      t.commentCount++;
    }
    this.write(s);
    return c;
  }

  async like(post: string, key: string, on: boolean, ref?: QuoteThread): Promise<number> {
    this.post = post;
    await this.wait();
    const s = this.read();
    const counts = (s.counts ??= {});
    const had = s.mine.includes(key);
    if (on !== had) {
      s.mine = on ? [...s.mine, key] : s.mine.filter((x) => x !== key);
      counts[key] = Math.max(0, (counts[key] ?? 0) + (on ? 1 : -1));
      if (ref && !(s.quotes ??= []).some((q) => threadKey(q) === key)) s.quotes.push(ref);
      this.write(s);
    }
    return counts[key] ?? 0;
  }
}

// ---------------------------------------------------------------- 真的

interface Saved extends Grant {
  me: Me;
}

const AUTH = "anchorite-comments-auth";

function isSaved(x: unknown): x is Saved {
  return isGrant(x) && isAuthor((x as { me?: unknown }).me);
}

class Real implements Api {
  private readonly base: string;
  private saved: Saved | null;

  constructor(base: string) {
    this.base = base.replace(/\/$/, "");
    this.saved = readStored(AUTH, isSaved);
  }

  private async call(path: string, init: RequestInit = {}): Promise<unknown> {
    let res: Response;
    try {
      res = await fetch(`${this.base}${path}`, { ...init, signal: AbortSignal.timeout(FETCH_TIMEOUT) });
    } catch {
      throw new ApiError("连不上评论服务", "network");
    }
    const body: unknown = await res.json().catch(() => null);
    if (res.status === 401) throw new ApiError(errorOf(body) ?? "登录过期了", "login");
    if (!res.ok) throw new ApiError(errorOf(body) ?? "评论服务出错了", res.status >= 500 || res.status === 429 ? "network" : "refused");
    return body;
  }

  private store(s: Saved | null): void {
    this.saved = s;
    if (s) localStorage.setItem(AUTH, JSON.stringify(s));
    else localStorage.removeItem(AUTH);
  }

  /** 能用的令牌：快过期了先换新的；换不了就要重新登录。 */
  private async token(): Promise<string> {
    const s = this.saved;
    if (!s) throw new ApiError("先用 GitHub 登录", "login");
    if (tokenFresh(s, Date.now())) return s.token;
    if (refreshGone(s, Date.now())) {
      this.store(null);
      throw new ApiError("登录过期了", "login");
    }
    try {
      const g = await this.call("/refresh", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refresh: s.refresh }) });
      // 换回来的不像令牌：续期令牌多半已经用掉了，只能重新登录。
      if (!isGrant(g)) throw new ApiError("登录过期了", "login");
      this.store({ ...g, me: s.me });
      return g.token;
    } catch (e) {
      if (e instanceof ApiError && e.kind === "login") this.store(null);
      throw e;
    }
  }

  private async gql(query: string, variables: Record<string, unknown>, token?: string): Promise<unknown> {
    const t = token ?? (await this.token());
    let res: Response;
    try {
      res = await fetch("https://api.github.com/graphql", {
        method: "POST",
        headers: { authorization: `bearer ${t}`, "content-type": "application/json" },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(FETCH_TIMEOUT),
      });
    } catch {
      throw new ApiError("连不上 GitHub", "network");
    }
    if (res.status === 401) {
      this.store(null);
      throw new ApiError("登录过期了", "login");
    }
    const body = (await res.json().catch(() => null)) as { data?: unknown; errors?: unknown } | null;
    if (!res.ok || (Array.isArray(body?.errors) && body.errors.length)) throw new ApiError("GitHub 那边出错了", res.status >= 500 || !res.ok ? "network" : "refused");
    return body?.data;
  }

  async load(post: string): Promise<PostThreads> {
    return served(await this.call(`/threads?post=${encodeURIComponent(post)}`), isPostThreads);
  }

  /** 本机存着的登录还能用吗：令牌没过期，或者过期了还能换新的。早就过期了（隔几天回来）的，当没登录、扔掉。 */
  me(): Me | null {
    const s = this.saved;
    if (s && !tokenFresh(s, Date.now()) && refreshGone(s, Date.now())) this.store(null);
    return this.saved?.me ?? null;
  }

  private async adopt(g: Grant): Promise<Me> {
    const v = (await this.gql(`query { viewer { login avatarUrl url } }`, {}, g.token)) as { viewer?: { login?: unknown; avatarUrl?: unknown; url?: unknown } } | null;
    const me = { login: v?.viewer?.login, avatar: v?.viewer?.avatarUrl, url: v?.viewer?.url };
    if (!isAuthor(me)) throw new ApiError("GitHub 那边出错了", "network");
    this.store({ ...g, me });
    return me;
  }

  /** 正在登录：那个小窗口和等它的过程。又点登录（同一个框再点、别的框也点）：不重开，把小窗口拉到前面，接着等同一个。 */
  private signing: { w: Window; done: Promise<Me> } | null = null;

  login(): Promise<Me> {
    if (this.signing && !this.signing.w.closed) {
      this.signing.w.focus();
      return this.signing.done;
    }
    const url = `${this.base}/login?return=${encodeURIComponent(location.origin + location.pathname + location.search)}`;
    const origin = new URL(this.base).origin;
    const w = open(url, "anchorite-login", "popup,width=520,height=680");
    if (!w) {
      // 小窗口被拦了：整页去，回来时 resume 接上（不回来，这个 Promise 不会有结果）。
      location.href = url;
      return new Promise(() => {});
    }
    const done = new Promise<Me>((resolve, reject) => {
      const stop = () => {
        removeEventListener("message", onMessage);
        clearInterval(poll);
      };
      const onMessage = (e: MessageEvent<unknown>) => {
        const g = e.origin === origin ? (e.data as Record<string, unknown> | null)?.[LOGIN_MESSAGE] : undefined;
        if (!g) return;
        stop();
        (e.source as Window | null)?.close();
        const error = errorOf(g);
        if (error) reject(new ApiError(error, "login"));
        else if (!isGrant(g)) reject(new ApiError("评论服务出错了", "login"));
        else this.adopt(g).then(resolve, reject);
      };
      addEventListener("message", onMessage);
      // 读者自己把小窗口关了：不再等，回到原样。
      const poll = setInterval(() => {
        if (!w.closed) return;
        stop();
        reject(new ApiError("登录窗口关掉了", "cancel"));
      }, 400);
    });
    this.signing = { w, done };
    const clear = () => {
      if (this.signing?.done === done) this.signing = null;
    };
    done.then(clear, clear);
    return done;
  }

  logout(): void {
    this.store(null);
  }

  async resume(): Promise<Me | null> {
    const m = new RegExp(`^#${LOGIN_HASH}=([^&]*)$`).exec(location.hash);
    if (!m) return null;
    history.replaceState(history.state, "", location.pathname + location.search);
    if (!m[1]) return this.me();
    const g = await this.call("/claim", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: decodeURIComponent(m[1]) }) });
    if (!isGrant(g)) throw new ApiError("评论服务出错了", "login");
    return this.adopt(g);
  }

  async likes(post: string): Promise<LikeSet> {
    const reader = readerId(false);
    return served(await this.call(`/likes?post=${encodeURIComponent(post)}${reader ? `&reader=${encodeURIComponent(reader)}` : ""}`), isLikeSet);
  }

  async ensure(ref: ThreadRef): Promise<Thread> {
    // 登录服务收下之前按同一条规则查（选了一大段、原文太长）：不像样的不用去问，同一句话当场说。
    // 查在取令牌之前：登录过期的人不用先重新登录一趟、回来才被告知这一段太长。
    const bad = checkRef(ref);
    if (typeof bad === "string") throw new ApiError(bad, "refused");
    const t = await this.token();
    const r = (await this.call("/threads", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${t}` },
      body: JSON.stringify(ref),
    })) as { key?: unknown; id?: unknown; number?: unknown; url?: unknown } | null;
    if (typeof r?.key !== "string" || typeof r.id !== "string" || typeof r.number !== "number" || typeof r.url !== "string") throw new ApiError("评论服务出错了", "network");
    return emptyThread(r.key, ref, { id: r.id, number: r.number, url: r.url });
  }

  async comment(threadId: string, body: string, replyTo?: string): Promise<Comment> {
    const data = (await this.gql(
      `mutation($d: ID!, $b: String!, $r: ID) { addDiscussionComment(input: { discussionId: $d, body: $b, replyToId: $r }) { comment { ${COMMENT_FIELDS} } } }`,
      { d: threadId, b: body, r: replyTo ?? null },
    )) as { addDiscussionComment?: { comment?: unknown } | null } | null;
    const c = data?.addDiscussionComment?.comment;
    if (!isGitHubComment(c)) throw new ApiError("GitHub 那边出错了", "network");
    return toComment(c);
  }

  async like(post: string, key: string, on: boolean, ref?: QuoteThread): Promise<number> {
    const ask = { post, key, on, reader: readerId(true), ref };
    // 和 ensure 一样：登录服务收下之前按同一条规则查，不像样的当场说。
    const bad = checkLike(ask);
    if (typeof bad === "string") throw new ApiError(bad, "refused");
    const r = (await this.call("/likes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(ask),
    })) as { n?: unknown } | null;
    const n = r?.n;
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0) throw new ApiError("评论服务出错了", "network");
    return n;
  }
}

/** 这个站上用哪一套；不开评论返回 null。 */
export function makeApi(): Api | null {
  // 开发时想不碰真数据地试（喜欢、发评论都是公开的）：localStorage 里 anchorite-comments-fake 设成 1，用假的。
  if (import.meta.env.DEV && localStorage.getItem("anchorite-comments-fake") === "1") return new Fake();
  if (COMMENTS_SERVICE) return new Real(COMMENTS_SERVICE);
  return import.meta.env.DEV ? new Fake() : null;
}
