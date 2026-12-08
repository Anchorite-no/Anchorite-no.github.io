// 评论的数据：读帖子、登录、开帖子、发评论、喜欢。
//
// 真的那一套：读和开帖子找登录服务（server/comments）；发评论、回复由浏览器拿着读者自己的令牌直接去 GitHub。
// 喜欢不用登录，也找登录服务（它记数，src/lib/thread.ts 的 LikeSet）：认的是这个浏览器自己生成的记号（readerId）。
// 开发时把登录服务的地址设成空（PUBLIC_COMMENTS_URL=，见下面 SERVICE）：用一套假的，存在这个浏览器里，登录一点就成，
// 好在本地把界面全走一遍（慢一点回来，看得见「正在……」的样子；localStorage 里 anchorite-comments-fake-fail 设成 1，
// 每次都失败，看出错的样子；设成 likes，只有读喜欢失败；设成 login，发评论时像登录早就过期了一样：登录被扔掉、说登录过期了）。
// 正式的站上地址设成空：不开评论（没有入口，正文照常）。不设就用线上那个服务。

import type { Comment, LikeSet, PostThreads, QuoteThread, Thread, ThreadRef } from "../../lib/thread.ts";
import { threadKey } from "../../lib/thread.ts";

/**
 * 登录服务的地址（server/comments，部署在 comments.zjurun.xyz）。构建时给 PUBLIC_COMMENTS_URL 可以换；
 * 给空字符串就关掉：开发时用存在浏览器里的假数据，正式站上不开评论。
 */
const SERVICE: string = (import.meta.env.PUBLIC_COMMENTS_URL as string | undefined) ?? "https://comments.zjurun.xyz";
export const REPO = "Anchorite-no/Anchorite-no.github.io";
/** 开不开评论：配了登录服务，或者在本地开发（用假的）。构建时文章页按它决定放不放文末那一块。 */
export const COMMENTS_ON = !!SERVICE || import.meta.env.DEV;

export interface Me {
  login: string;
  avatar: string;
  url: string;
}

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

// ---------------------------------------------------------------- 假的

interface FakeStore {
  threads: Thread[];
  /** 喜欢：每样东西几个人、被喜欢过的句子、这个浏览器喜欢过哪些。 */
  counts?: Record<string, number>;
  quotes?: QuoteThread[];
  mine: string[];
}

class Fake implements Api {
  private post = "";
  private who: Me | null = null;

  constructor() {
    const saved = localStorage.getItem("anchorite-comments-fake-me");
    this.who = saved ? (JSON.parse(saved) as Me) : null;
  }

  private key(post: string): string {
    return `anchorite-comments-fake:${post}`;
  }

  private read(): FakeStore {
    const raw = localStorage.getItem(this.key(this.post));
    return raw ? (JSON.parse(raw) as FakeStore) : { threads: [], mine: [] };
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
      t = { id: `D_${Math.random().toString(36).slice(2)}`, number: s.threads.length + 1, url: "https://github.com/", key, ref, hearts: 0, commentCount: 0, comments: [] };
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
      hearts: 0,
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

interface Grant {
  token: string;
  expiresAt: number;
  refresh: string;
  refreshExpiresAt: number;
}

interface Saved extends Grant {
  me: Me;
}

const AUTH = "anchorite-comments-auth";
const COMMENT_FIELDS = `id url createdAt isMinimized bodyHTML authorAssociation
  author { login avatarUrl url }
  reactionGroups { content reactors { totalCount } }`;

function toComment(c: any): Comment {
  return {
    id: c.id,
    url: c.url,
    author: c.author ? { login: c.author.login, avatar: c.author.avatarUrl, url: c.author.url } : null,
    owner: c.authorAssociation === "OWNER",
    createdAt: c.createdAt,
    html: c.bodyHTML,
    hearts: c.reactionGroups?.find((g: any) => g.content === "HEART")?.reactors?.totalCount ?? 0,
    minimized: c.isMinimized,
    replyCount: 0,
    replies: [],
  };
}

class Real implements Api {
  private readonly base: string;
  private saved: Saved | null;

  constructor(base: string) {
    this.base = base.replace(/\/$/, "");
    try {
      this.saved = JSON.parse(localStorage.getItem(AUTH) ?? "null") as Saved | null;
    } catch {
      this.saved = null;
    }
  }

  private async call(path: string, init: RequestInit = {}): Promise<any> {
    let res: Response;
    try {
      res = await fetch(`${this.base}${path}`, { ...init, signal: AbortSignal.timeout(15_000) });
    } catch {
      throw new ApiError("连不上评论服务", "network");
    }
    const body = await res.json().catch(() => null);
    if (res.status === 401) throw new ApiError(body?.error ?? "登录过期了", "login");
    if (!res.ok) throw new ApiError(body?.error ?? "评论服务出错了", res.status >= 500 || res.status === 429 ? "network" : "refused");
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
    if (!s.expiresAt || Date.now() < s.expiresAt - 60_000) return s.token;
    if (!s.refresh || (s.refreshExpiresAt && Date.now() > s.refreshExpiresAt)) {
      this.store(null);
      throw new ApiError("登录过期了", "login");
    }
    try {
      const g = (await this.call("/refresh", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refresh: s.refresh }) })) as Grant;
      this.store({ ...g, me: s.me });
      return g.token;
    } catch (e) {
      if (e instanceof ApiError && e.kind === "login") this.store(null);
      throw e;
    }
  }

  private async gql(query: string, variables: Record<string, unknown>, token?: string): Promise<any> {
    const t = token ?? (await this.token());
    let res: Response;
    try {
      res = await fetch("https://api.github.com/graphql", {
        method: "POST",
        headers: { authorization: `bearer ${t}`, "content-type": "application/json" },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new ApiError("连不上 GitHub", "network");
    }
    if (res.status === 401) {
      this.store(null);
      throw new ApiError("登录过期了", "login");
    }
    const body = await res.json().catch(() => null);
    if (!res.ok || body?.errors?.length) throw new ApiError("GitHub 那边出错了", res.status >= 500 || !res.ok ? "network" : "refused");
    return body.data;
  }

  load(post: string): Promise<PostThreads> {
    return this.call(`/threads?post=${encodeURIComponent(post)}`);
  }

  /** 本机存着的登录还能用吗：令牌没过期，或者过期了还能换新的。早就过期了（隔几天回来）的，当没登录、扔掉。 */
  me(): Me | null {
    const s = this.saved;
    if (s && s.expiresAt && Date.now() >= s.expiresAt - 60_000 && (!s.refresh || (s.refreshExpiresAt && Date.now() > s.refreshExpiresAt))) this.store(null);
    return this.saved?.me ?? null;
  }

  private async adopt(g: Grant): Promise<Me> {
    const v = await this.gql(`query { viewer { login avatarUrl url } }`, {}, g.token);
    const me = { login: v.viewer.login, avatar: v.viewer.avatarUrl, url: v.viewer.url };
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
      const onMessage = (e: MessageEvent) => {
        if (e.origin !== origin || !e.data?.anchoriteLogin) return;
        stop();
        (e.source as Window | null)?.close();
        const g = e.data.anchoriteLogin as Grant & { error?: string };
        if (g.error) reject(new ApiError(g.error, "login"));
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
    const m = /^#comments-login=([^&]*)$/.exec(location.hash);
    if (!m) return null;
    history.replaceState(history.state, "", location.pathname + location.search);
    if (!m[1]) return this.me();
    const g = (await this.call("/claim", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: decodeURIComponent(m[1]) }) })) as Grant;
    return this.adopt(g);
  }

  likes(post: string): Promise<LikeSet> {
    const reader = readerId(false);
    return this.call(`/likes?post=${encodeURIComponent(post)}${reader ? `&reader=${encodeURIComponent(reader)}` : ""}`);
  }

  async ensure(ref: ThreadRef): Promise<Thread> {
    const t = await this.token();
    const r = await this.call("/threads", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${t}` },
      body: JSON.stringify(ref),
    });
    return { id: r.id, number: r.number, url: r.url, key: r.key, ref, hearts: 0, commentCount: 0, comments: [] };
  }

  async comment(threadId: string, body: string, replyTo?: string): Promise<Comment> {
    const data = await this.gql(
      `mutation($d: ID!, $b: String!, $r: ID) { addDiscussionComment(input: { discussionId: $d, body: $b, replyToId: $r }) { comment { ${COMMENT_FIELDS} } } }`,
      { d: threadId, b: body, r: replyTo ?? null },
    );
    return toComment(data.addDiscussionComment.comment);
  }

  async like(post: string, key: string, on: boolean, ref?: QuoteThread): Promise<number> {
    const r = await this.call("/likes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ post, key, on, reader: readerId(true), ref }),
    });
    return Number(r?.n ?? 0);
  }
}

/** 这个站上用哪一套；不开评论返回 null。 */
export function makeApi(): Api | null {
  // 开发时想不碰真数据地试（喜欢、发评论都是公开的）：localStorage 里 anchorite-comments-fake 设成 1，用假的。
  if (import.meta.env.DEV && localStorage.getItem("anchorite-comments-fake") === "1") return new Fake();
  if (SERVICE) return new Real(SERVICE);
  return import.meta.env.DEV ? new Fake() : null;
}
