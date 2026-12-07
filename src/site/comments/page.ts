// 一篇文章上评论的状态，和几处（小条、浮层、文末）都要用的动作：登录、发评论、喜欢。
// 动作先在本地改好、通知各处重画（读者的那一下同一帧就看得见），再去问服务；失败了改回来，把原因交给调用的那一处
// 在原地说（第 6、7 条）。

import { findQuote } from "../../lib/anchor.ts";
import type { Comment, PostThreads, QuoteThread, Thread, ThreadRef } from "../../lib/thread.ts";
import { threadKey } from "../../lib/thread.ts";
import { ApiError, type Api, type Me } from "./api.ts";
import type { Composer } from "./compose.ts";
import type { TextMap } from "./text.ts";

/** 找回了位置的一句话的帖子：在这一串字（TextMap.text）里的 [start, end)。 */
export interface Anchor {
  key: string;
  thread: Thread;
  start: number;
  end: number;
}

/** parent：comment 是回复时，它回复的那条顶层评论。 */
export type Change = { kind: "load" } | { kind: "me" } | { kind: "thread"; thread: Thread; comment?: Comment; parent?: string } | { kind: "heart"; id: string };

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
  mine: Set<string>;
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
  /** 没发出去、框又已经关了：那一句为什么没发出去，再打开这一句时在框里说（keepFailed）。 */
  failed: Map<string, string>;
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
  const msg = e instanceof ApiError && e.kind === "cancel" ? "" : e instanceof ApiError ? `刚才没发出去：${e.message}，再点一下发送。` : "刚才没发出去：出了点问题，再点一下发送。";
  // 这一句此刻有框开着（读者又打开了这一句）：字接在框里的后面，当场说。
  const box = p.boxes.get(key);
  if (box) {
    if (!box.value().includes(text)) box.append(text);
    if (msg) box.note(msg);
    return;
  }
  const had = p.drafts.get(key);
  // 后来又写了别的：空一行接在后面（Markdown 里是另起一段）。
  p.drafts.set(key, had && had !== text && !had.includes(text) ? [had, text].join(String.fromCharCode(10, 10)) : text);
  if (msg) p.failed.set(key, msg);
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

/** 这一篇上所有能点喜欢的东西（帖子、评论、回复）。 */
export function allIds(p: Page): string[] {
  const ids: string[] = [];
  const threads = [...(p.data.post ? [p.data.post] : []), ...p.data.quotes];
  for (const t of threads) {
    ids.push(t.id);
    for (const c of t.comments) {
      ids.push(c.id);
      for (const r of c.replies) ids.push(r.id);
    }
  }
  return ids;
}

/** 喜欢的东西（帖子或评论）在哪：拿来就地改数。 */
function subject(p: Page, id: string): { hearts: number } | undefined {
  for (const t of [...(p.data.post ? [p.data.post] : []), ...p.data.quotes]) {
    if (t.id === id) return t;
    for (const c of t.comments) {
      if (c.id === id) return c;
      for (const r of c.replies) if (r.id === id) return r;
    }
  }
  return undefined;
}

/** 登录了就是那个人；没有就登录（小窗口）。登录完重新问一遍我点过哪些喜欢。 */
export async function needMe(p: Page): Promise<Me> {
  if (p.me) return p.me;
  const me = await p.api.login();
  p.me = me;
  p.mine = await p.api.mine(allIds(p)).catch(() => p.mine);
  changed(p, { kind: "me" });
  return me;
}

/** 整页去登录之前记下手上正在写的，回来接着写。 */
export interface Pending {
  post: string;
  ref: ThreadRef;
  text: string;
  replyTo?: string;
}
const PENDING = "anchorite-comments-pending";

export function savePending(d: Pending): void {
  sessionStorage.setItem(PENDING, JSON.stringify(d));
}

export function takePending(post: string): Pending | null {
  const raw = sessionStorage.getItem(PENDING);
  if (!raw) return null;
  sessionStorage.removeItem(PENDING);
  try {
    const d = JSON.parse(raw) as Pending;
    return d.post === post ? d : null;
  } catch {
    return null;
  }
}

/**
 * 写评论的框没加载出来、读者点了「刷新」：记下是哪一块（文末、选字的小条、句尾气泡的浮层、某一条下面的回复）和
 * 写了什么。刷新回来、评论读进来以后重新打开那一块，字放回去（main.ts）。
 */
export type Kept = { post: string; text: string } & (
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

/** 这个帖子（还没有就开一个）。开了的放进这一篇的数据里，一句话的找好位置。 */
export async function threadFor(p: Page, ref: ThreadRef): Promise<Thread> {
  const key = threadKey(ref);
  const have = ref.kind === "post" ? p.data.post : p.data.quotes.find((t) => t.key === key);
  if (have) return have;
  const t = await p.api.ensure(ref);
  if (ref.kind === "post") p.data.post = t;
  else {
    p.data.quotes.push(t);
    const at = findQuote(p.map.text, ref);
    if (at !== null) p.anchors.set(t.key, { key: t.key, thread: t, start: at, end: at + ref.quote.length });
  }
  return t;
}

/** 发一条（replyTo：回复哪一条顶层评论）。要先登录的先登录。 */
/** html：编辑器渲染好的样子，只有开发时的假数据拿来显示（真的由 GitHub 按 Markdown 渲染）。 */
export async function post(p: Page, ref: ThreadRef, text: string, replyTo?: string, html?: string): Promise<{ thread: Thread; comment: Comment }> {
  savePending({ post: p.post, ref, text, replyTo });
  await needMe(p);
  sessionStorage.removeItem(PENDING);
  const thread = await threadFor(p, ref);
  const comment = await p.api.comment(thread.id, text, replyTo, html);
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

/** 喜欢 / 不喜欢了。先在本地改（同一帧看得见），失败了改回来再抛出去。 */
export async function toggleHeart(p: Page, id: string): Promise<void> {
  await needMe(p);
  await setHeart(p, id, !p.mine.has(id));
}

/** 把喜欢设成 on（已经是就什么都不做）。先在本地改（同一帧看得见），失败了改回来再抛出去。要先登录好。 */
export async function setHeart(p: Page, id: string, on: boolean): Promise<void> {
  if (p.mine.has(id) === on) return;
  const s = subject(p, id);
  const flip = (v: boolean) => {
    if (v) p.mine.add(id);
    else p.mine.delete(id);
    if (s) s.hearts = Math.max(0, s.hearts + (v ? 1 : -1));
    changed(p, { kind: "heart", id });
  };
  flip(on);
  try {
    await p.api.heart(id, on);
  } catch (e) {
    flip(!on);
    throw e;
  }
}

/** 喜欢一句话：这句还没有帖子就先开一个。 */
export async function heartQuote(p: Page, ref: ThreadRef): Promise<Thread> {
  await needMe(p);
  const t = await threadFor(p, ref);
  changed(p, { kind: "thread", thread: t });
  await toggleHeart(p, t.id);
  return t;
}
