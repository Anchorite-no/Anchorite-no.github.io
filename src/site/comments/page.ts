// 一篇文章上评论的状态，和几处（小条、浮层、文末）都要用的动作：登录、发评论、喜欢（不用登录，登录服务记数）。
// 动作先在本地改好、通知各处重画（读者的那一下同一帧就看得见），再去问服务；失败了改回来，把原因交给调用的那一处
// 在原地说（第 6、7 条）。

import { findQuote } from "../../lib/anchor.ts";
import type { Comment, LikeSet, PostThreads, QuoteThread, Thread, ThreadRef } from "../../lib/thread.ts";
import { threadKey } from "../../lib/thread.ts";
import { ApiError, type Api, type Me } from "./api.ts";
import type { Auth, Composer } from "./compose.ts";
import type { TextMap } from "./text.ts";

/** 找回了位置的一句话的帖子：在这一串字（TextMap.text）里的 [start, end)。 */
export interface Anchor {
  key: string;
  thread: Thread;
  start: number;
  end: number;
}

/** parent：comment 是回复时，它回复的那条顶层评论。 */
/** recall：缩回去的浮层又被点回来了，里面的心去取自己早先没点上的那句话（likeMissed）。 */
export type Change =
  | { kind: "load" }
  | { kind: "me" }
  | { kind: "thread"; thread: Thread; comment?: Comment; parent?: string }
  | { kind: "heart"; id: string }
  | { kind: "recall" };

export interface Page {
  api: Api;
  post: string;
  /** 绝对定位的参照：.post-body。 */
  body: HTMLElement;
  prose: HTMLElement;
  map: TextMap;
  data: PostThreads;
  anchors: Map<string, Anchor>;
  /** 找不回位置的（文章改过）：只在文末列出，原句划掉。 */
  orphans: Thread[];
  /** 每样东西几个人喜欢（键见 src/lib/thread.ts：整篇、一句话和帖子同名，评论是 c: 加 id）。 */
  likes: Map<string, number>;
  /** 这个浏览器喜欢过的（同样的键）。 */
  mine: Set<string>;
  /**
   * 读者要的那一头（每样东西一份）：点了、还没和服务对上时有值，各处的心（文末、浮层、小条、评论）都照它画；对上了拿掉。
   * 各样东西各对各的：连着喜欢几句，哪一句都不丢（第 4 条）。
   */
  wants: Map<string, { on: boolean; ref?: QuoteThread }>;
  /** 正在对的那个过程（每样东西一个）。 */
  syncs: Map<string, Promise<void>>;
  /** 这一次读喜欢开始以后读者动过的：读回来的那一份不知道这几下，这几样照本地的。 */
  touched: Set<string>;
  /** 没点上、当时读者没看着那一处（小条已经换到别的句子了）：再选中这一句时在小条里说。 */
  likeMissed: Map<string, string>;
  me: Me | null;
  signal: AbortSignal;
  listeners: Set<(c: Change) => void>;
  /**
   * 对一句话写了、没发出去就关掉的字，按句子的键记着：小条和浮层是同一句的同一个框，共用一份；再打开（选字点
   * 「评论」、点气泡）时放回去。
   */
  drafts: Map<string, string>;
  /**
   * 哪几个写评论的框正在发（认的是框，不是句子：同一句后来新开的框照常记草稿）。发的途中框被关掉，正在发的字不记成
   * 草稿（不然再打开时框里又是正在发的那段，发出去以后还在，像没发出去）。
   */
  sending: WeakSet<object>;
  /** 没发出去、框又已经关了：那一句出的错，再打开这一句时在框里说（按那时登没登录说，keepFailed）。 */
  failed: Map<string, unknown>;
  /** 每一句此刻开着的写评论的框（小条、浮层登记）：早先往这一句发的没发出去，直接回到这个框里、当场说。 */
  boxes: Map<string, Composer>;
}

/** 这一句的框关掉了，写着的字记成草稿（空的就不记）。 */
export function putDraft(p: Page, key: string, value: string): void {
  if (value.trim()) p.drafts.set(key, value);
  else p.drafts.delete(key);
}

/** 这一句的草稿拿出来放进框里：框拿着它（关掉时再记），草稿里不留，发出去以后不会又冒出来。 */
export function takeDraft(p: Page, key: string): string | undefined {
  const v = p.drafts.get(key);
  p.drafts.delete(key);
  return v;
}

/**
 * 往一句话发、发的途中框被关掉、没发出去：字记回这一句的草稿（这一句后来又写了别的，接在后面，不盖掉），连同为什么
 * 没发出去，再打开这一句时放回框里、说清楚，「发送」就在旁边（第 7 条）。读者自己取消的（登录窗口关了）不算失败。
 */
export function keepFailed(p: Page, key: string, text: string, e: unknown): void {
  const cancel = e instanceof ApiError && e.kind === "cancel";
  // 这一句此刻有框开着（读者又打开了这一句）：字接在框里的后面，当场说。
  const box = p.boxes.get(key);
  if (box) {
    if (!box.value().includes(text)) box.append(text);
    if (!cancel) box.failed(e, true);
    return;
  }
  const had = p.drafts.get(key);
  // 后来又写了别的：空一行接在后面（Markdown 里是另起一段）。
  p.drafts.set(key, had && had !== text && !had.includes(text) ? [had, text].join(String.fromCharCode(10, 10)) : text);
  if (!cancel) p.failed.set(key, e);
}

export function changed(p: Page, c: Change): void {
  for (const fn of p.listeners) fn(c);
}

/** 拿原文在正文里找回每一句的位置。 */
export function anchorAll(p: Page): void {
  p.anchors.clear();
  p.orphans = [];
  for (const t of p.data.quotes) {
    if (t.ref.kind !== "quote") continue;
    const at = findQuote(p.map.text, t.ref);
    if (at === null) p.orphans.push(t);
    else p.anchors.set(t.key, { key: t.key, thread: t, start: at, end: at + t.ref.quote.length });
  }
}

/** 几个人喜欢这样东西（服务给的，加上本地已经改好的）。 */
export function likeCount(p: Page, key: string): number {
  return p.likes.get(key) ?? 0;
}

/** 读者要的那一头：点了还没对上照点的，不然照数据。 */
export function wantedOn(p: Page, key: string): boolean {
  return p.wants.get(key)?.on ?? p.mine.has(key);
}

/** 画出来的数：读者要的那一头和数据不一样时（点了、还没对上），先照点的加减一。 */
export function shownCount(p: Page, key: string): number {
  const mine = p.mine.has(key);
  const on = wantedOn(p, key);
  return likeCount(p, key) + (on === mine ? 0 : on ? 1 : -1);
}

/**
 * 点一下心：读者要的那一头翻过来，同一帧各处照它画；这样东西还没有在对的过程就起一个，把服务对到读者最后要的那一头
 * （对的时候又点了就接着对：等网络时再点就是改主意，不被忽略、不排队一下一下去切，第 4、6 条）。返回对完的那一刻；
 * 没点上抛出去，点的那一处在原地说（第 7 条）。
 */
export function flipHeart(p: Page, key: string, ref?: QuoteThread): Promise<void> {
  // 又点了一下：早先没点上的那句话作废（不然按钮已经是喜欢了，旁边还说刚才没点上）。
  p.likeMissed.delete(key);
  p.wants.set(key, { on: !wantedOn(p, key), ref: ref ?? p.wants.get(key)?.ref });
  changed(p, { kind: "heart", id: key });
  let run = p.syncs.get(key);
  if (!run) {
    run = (async () => {
      try {
        for (let w = p.wants.get(key); w && p.mine.has(key) !== w.on; w = p.wants.get(key)) await setHeart(p, key, w.on, w.ref);
      } finally {
        p.wants.delete(key);
        p.syncs.delete(key);
        changed(p, { kind: "heart", id: key });
      }
    })();
    p.syncs.set(key, run);
  }
  return run;
}

/**
 * 一句话在这一篇的数据里（还没有就加一个空的：没人评论过、还没有帖子，id 是空的，第一次评论时才开帖子，threadFor）。
 * 有了它，这一句就能找回位置、画线和气泡。
 */
export function sentence(p: Page, ref: QuoteThread): Thread {
  const key = threadKey(ref);
  const have = p.data.quotes.find((t) => t.key === key);
  if (have) return have;
  const t: Thread = { id: "", number: 0, url: "", key, ref, hearts: 0, commentCount: 0, comments: [] };
  p.data.quotes.push(t);
  const at = findQuote(p.map.text, ref);
  if (at !== null) p.anchors.set(key, { key, thread: t, start: at, end: at + ref.quote.length });
  return t;
}

/**
 * 读进来的喜欢放进这一篇的数据：数、我喜欢过哪些；被喜欢过、还没有帖子的句子加进来（找回位置要在这之后）。
 * 这一次读开始以后读者动过的（touched，包括还在送的、已经送完的）照本地的：读进来的那份是动之前的。
 */
export function takeLikes(p: Page, set: LikeSet): void {
  const likes = new Map(Object.entries(set.counts));
  const mine = new Set(set.mine);
  for (const key of new Set([...p.touched, ...p.wants.keys()])) {
    likes.set(key, likeCount(p, key));
    if (p.mine.has(key)) mine.add(key);
    else mine.delete(key);
  }
  p.likes = likes;
  p.mine = mine;
  for (const ref of set.quotes) {
    const key = threadKey(ref);
    if (!p.data.quotes.some((t) => t.key === key)) p.data.quotes.push({ id: "", number: 0, url: "", key, ref, hearts: 0, commentCount: 0, comments: [] });
  }
}

/**
 * 只登录、不发（评论框上的「登录」）。keep：那个框先把写着的字和自己在哪记下来（和编辑器没加载出来点「刷新」是同一份
 * 记录，saveKept）：小窗口被拦、整页跳去登录的话，回来时 main.ts 照它重新打开那一块（文末、小条、浮层、某一条的
 * 回复框），字放回去；登好了、没登上、关了小窗口，这份记录就扔掉。
 */
export async function signIn(p: Page, keep: () => void): Promise<void> {
  keep();
  markLogin();
  try {
    await needMe(p);
  } finally {
    dropKept();
  }
}

/** 退出登录，或者发现登录已经过期：本机的令牌扔掉，各处的评论框跟着变回「登录」、头像收回去。 */
export function signOut(p: Page): void {
  p.api.logout();
  if (!p.me) return;
  p.me = null;
  changed(p, { kind: "me" });
}

/** 给评论框的登录（compose.ts 的 Auth）。watch 返回摘掉的函数：框不在页面上了就摘（小条、浮层每打开一次是一个新框）。 */
export function authFor(p: Page): Auth {
  return {
    me: () => p.me,
    login: (keep) => signIn(p, keep),
    logout: () => signOut(p),
    watch: (fn) => {
      const on = (c: Change) => {
        if (c.kind === "me") fn();
      };
      p.listeners.add(on);
      return () => p.listeners.delete(on);
    },
  };
}

/** 登录了就是那个人；没有就登录（小窗口）。只有写评论要登录，喜欢不用。 */
export async function needMe(p: Page): Promise<Me> {
  if (p.me) return p.me;
  const me = await p.api.login();
  p.me = me;
  changed(p, { kind: "me" });
  return me;
}

/**
 * 写评论的框没加载出来、读者点了「刷新」：记下是哪一块（文末、选字的小条、句尾气泡的浮层、某一条下面的回复）和
 * 写了什么。刷新回来、评论读进来以后重新打开那一块，字放回去（main.ts）。
 */
/** 点「登录」、整页跳去登录之前也记这一份（signIn），login 为真：回来没登上时在放回去的框里说。 */
export type Kept = { post: string; text: string; login?: boolean } & (
  | { where: "post" }
  | { where: "quote"; ref: QuoteThread }
  | { where: "pop"; key: string }
  | { where: "reply"; id: string; pop?: string }
);
const KEPT = "anchorite-comments-kept";

export function saveKept(d: Kept): void {
  try {
    sessionStorage.setItem(KEPT, JSON.stringify(d));
  } catch {
    // 存不下也照样刷新：读者点的就是刷新。
  }
}

/** 这一份是去登录之前记的：回来时要是没登上，在放回去的框里说（main.ts）。 */
function markLogin(): void {
  try {
    const raw = sessionStorage.getItem(KEPT);
    if (raw) sessionStorage.setItem(KEPT, JSON.stringify({ ...(JSON.parse(raw) as Kept), login: true }));
  } catch {
    // 存储用不了：回来时只是不说。
  }
}

/** 登录完了（登上、没登上、关了小窗口）：登录前记下的那一份用不着了。 */
export function dropKept(): void {
  try {
    sessionStorage.removeItem(KEPT);
  } catch {
    // 存储用不了：本来也没记下。
  }
}

export function takeKept(post: string): Kept | null {
  try {
    const raw = sessionStorage.getItem(KEPT);
    if (!raw) return null;
    const d = JSON.parse(raw) as Kept;
    if (d.post !== post) return null;
    sessionStorage.removeItem(KEPT);
    return d;
  } catch {
    return null;
  }
}

/**
 * 这个帖子（还没有就开一个）。开了的放进这一篇的数据里，一句话的找好位置。只被喜欢过的句子已经在数据里、还没有帖子
 * （id 是空的）：开了以后填上它的 id，线和气泡还是原来那一份。
 */
export async function threadFor(p: Page, ref: ThreadRef): Promise<Thread> {
  const key = threadKey(ref);
  const have = ref.kind === "post" ? p.data.post : p.data.quotes.find((t) => t.key === key);
  if (have?.id) return have;
  const t = await p.api.ensure(ref);
  if (have) {
    Object.assign(have, { id: t.id, number: t.number, url: t.url });
    return have;
  }
  if (ref.kind === "post") p.data.post = t;
  else {
    p.data.quotes.push(t);
    const at = findQuote(p.map.text, ref);
    if (at !== null) p.anchors.set(t.key, { key: t.key, thread: t, start: at, end: at + ref.quote.length });
  }
  return t;
}

/**
 * 发一条（replyTo：回复哪一条顶层评论）。要已经登录（没登录时框上是「登录」，点了只登录，见 signIn）。登录早就过期了
 * （隔几天回来、令牌换不了新的）：当场当成没登录，各处的框变回「登录」，没发出去的话在框里说（第 7 条）。
 */
/** html：编辑器渲染好的样子，只有开发时的假数据拿来显示（真的由 GitHub 按 Markdown 渲染）。 */
export async function post(p: Page, ref: ThreadRef, text: string, replyTo?: string, html?: string): Promise<{ thread: Thread; comment: Comment }> {
  let thread: Thread;
  let comment: Comment;
  try {
    thread = await threadFor(p, ref);
    comment = await p.api.comment(thread.id, text, replyTo, html);
  } catch (e) {
    if (e instanceof ApiError && e.kind === "login") signOut(p);
    throw e;
  }
  const parent = replyTo ? thread.comments.find((c) => c.id === replyTo) : undefined;
  if (parent) {
    parent.replies.push(comment);
    parent.replyCount++;
  } else {
    thread.comments.push(comment);
    thread.commentCount++;
  }
  changed(p, { kind: "thread", thread, comment, parent: parent?.id });
  return { thread, comment };
}

/**
 * 把喜欢设成 on（已经是就什么都不做）。先在本地改（同一帧看得见），失败了改回来再抛出去；成功了用服务给的数
 * （别人同时也点了的话，数跟着对上）。不用登录。
 */
export async function setHeart(p: Page, key: string, on: boolean, ref?: QuoteThread): Promise<void> {
  if (p.mine.has(key) === on) return;
  const flip = (v: boolean) => {
    if (v) p.mine.add(key);
    else p.mine.delete(key);
    p.likes.set(key, Math.max(0, likeCount(p, key) + (v ? 1 : -1)));
    changed(p, { kind: "heart", id: key });
  };
  flip(on);
  try {
    const n = await p.api.like(p.post, key, on, ref);
    // 对上了才算动过（读回来的那份照本地的）：没点上的已经改回去了，读回来的那份才是对的。还在送的由 wants 盖住。
    p.touched.add(key);
    if (p.mine.has(key) === on && n !== likeCount(p, key)) {
      p.likes.set(key, n);
      changed(p, { kind: "heart", id: key });
    }
  } catch (e) {
    flip(!on);
    throw e;
  }
}
