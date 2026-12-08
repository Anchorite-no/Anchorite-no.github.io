// 一篇文章上评论的状态（Page），和几处（小条、浮层、文末）都要用的动作：找回位置、登录、发评论。喜欢在 likes.ts，
// 没发出去的字在 drafts.ts。动作先在本地改好、通知各处重画（读者的那一下同一帧就看得见），再去问服务；失败了改回来，
// 把原因交给调用的那一处在原地说（反馈即时、失败在原地说清楚）。

import { findQuote } from "../../lib/anchor.ts";
import type { Comment, PostThreads, QuoteThread, Thread, ThreadRef } from "../../lib/thread.ts";
import { emptyThread, threadKey } from "../../lib/thread.ts";
import { ApiError, type Api, type Me } from "./api.ts";
import type { Auth } from "./compose-account.ts";
import type { Composer } from "./compose.ts";
import { dropKept, markLogin } from "./drafts.ts";
import type { TextMap } from "./text.ts";

/** 找回了位置的一句话的帖子：在这一串字（TextMap.text）里的 [start, end)。 */
export interface Anchor {
  key: string;
  thread: Thread;
  start: number;
  end: number;
}

/**
 * parent：comment 是回复时，它回复的那条顶层评论。
 * recall：缩回去的浮层又被点回来了，里面的心去取自己早先没点上的那句话（likeMissed）。
 */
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
   * 各样东西各对各的：连着喜欢几句，哪一句都不丢（随时可打断）。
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
  /** n 在一个正在缩回去的评论框（pop.ts）里：读者已经不看它了，那里出的错不当场说。 */
  inClosingPop(n: Node): boolean;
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

/**
 * 一句话在这一篇的数据里（还没有就加一个空的：没人评论过、还没有帖子，id 是空的，第一次评论时才开帖子，threadFor）。
 * 有了它，这一句就能找回位置、画线和气泡。
 */
export function sentence(p: Page, ref: QuoteThread): Thread {
  const key = threadKey(ref);
  const have = p.data.quotes.find((t) => t.key === key);
  if (have) return have;
  const t = emptyThread(key, ref);
  p.data.quotes.push(t);
  const at = findQuote(p.map.text, ref);
  if (at !== null) p.anchors.set(key, { key, thread: t, start: at, end: at + ref.quote.length });
  return t;
}

/**
 * 只登录、不发（评论框上的「登录」）。keep：那个框先把写着的字和自己在哪记下来（和编辑器没加载出来点「刷新」是同一份
 * 记录，saveKept）：小窗口被拦、整页跳去登录的话，回来时 main.ts 照它重新打开那一块（文末、小条、浮层、某一条的
 * 回复框），字放回去；登好了、没登上、关了小窗口，这份记录就扔掉。
 */
async function signIn(p: Page, keep: () => void): Promise<void> {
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
async function needMe(p: Page): Promise<Me> {
  if (p.me) return p.me;
  const me = await p.api.login();
  p.me = me;
  changed(p, { kind: "me" });
  return me;
}

/**
 * 这个帖子（还没有就开一个）。开了的放进这一篇的数据里，一句话的找好位置。只被喜欢过的句子已经在数据里、还没有帖子
 * （id 是空的）：开了以后填上它的 id，线和气泡还是原来那一份。
 */
async function threadFor(p: Page, ref: ThreadRef): Promise<Thread> {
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
 * （隔几天回来、令牌换不了新的）：当场当成没登录，各处的框变回「登录」，没发出去的话在框里说（失败在原地说清楚）。
 * html：编辑器渲染好的样子，只有开发时的假数据拿来显示（真的由 GitHub 按 Markdown 渲染）。
 */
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
