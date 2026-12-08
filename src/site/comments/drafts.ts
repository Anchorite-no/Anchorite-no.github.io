// 写了还没发出去的字：框关掉时按句子记在 Page.drafts 里，再打开这一句时放回去；发的途中框被关掉、没发出去的，连同
// 为什么，也记回这里。刷新、整页去登录之前记在 sessionStorage 里的那一份（Kept），回来时 main.ts 照它重新打开那一块。

import { checkRef, type QuoteThread } from "../../lib/thread.ts";
import { ApiError } from "./api.ts";
import type { Composer } from "./compose.ts";
import type { Page } from "./page.ts";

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
 * 发出去的那个框里，这段字还在不在：就是它，或者读者在它前面、后面又接着写了。只对同一个框这样认；别的框、草稿里
 * 只认一模一样的，字面上碰巧含着（「好」在「好像不太对」里）不算，那样会把没发出去的那一条丢掉。宁可重复。
 */
export const holds = (all: string, text: string): boolean => all === text || all.startsWith(text) || all.endsWith(text);

/**
 * 往一句话发、发的途中框被关掉、没发出去：字记回这一句的草稿（这一句后来又写了别的，接在后面，不盖掉），连同为什么
 * 没发出去，再打开这一句时放回框里、说清楚，「发送」就在旁边（失败在原地说清楚）。读者自己取消的（登录窗口关了）不算失败。
 */
export function keepFailed(p: Page, key: string, text: string, e: unknown, from?: Composer): void {
  const cancel = e instanceof ApiError && e.kind === "cancel";
  // 这一句此刻有框开着（读者又打开了这一句）：字接在框里的后面，当场说。
  const box = p.boxes.get(key);
  if (box) {
    // 开着的就是发出去的那个框（缩回途中又点开了）：字本来就在里面。是另一个框：一模一样才算已经有了。
    if (!(box === from ? holds(box.value(), text) : box.value() === text)) box.append(text);
    if (!cancel) box.failed(e, true);
    return;
  }
  const had = p.drafts.get(key);
  // 后来又写了别的：空一行接在后面（Markdown 里是另起一段），不盖掉后写的。草稿就是这一段时不重复记。
  p.drafts.set(key, !had || had === text ? text : [had, text].join(String.fromCharCode(10, 10)));
  if (!cancel) p.failed.set(key, e);
}

/**
 * 写评论的框没加载出来、读者点了「刷新」：记下是哪一块（文末、选字的小条、句尾气泡的浮层、某一条下面的回复）和
 * 写了什么。刷新回来、评论读进来以后重新打开那一块，字放回去（main.ts）。
 * 点「登录」、整页跳去登录之前也记这一份（signIn），login 为真：回来没登上时在放回去的框里说。
 */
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
export function markLogin(): void {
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

/** 存着的这一份像不像样：坏了的（被改过、旧版本留下的）当成没有，不拿它去重新打开哪一块。 */
export function isKept(x: unknown): x is Kept {
  if (typeof x !== "object" || x === null) return false;
  const k = x as { post?: unknown; text?: unknown; login?: unknown; where?: unknown; ref?: unknown; key?: unknown; id?: unknown; pop?: unknown };
  if (typeof k.post !== "string" || typeof k.text !== "string" || (k.login !== undefined && typeof k.login !== "boolean")) return false;
  if (k.where === "post") return true;
  if (k.where === "quote") {
    const ref = checkRef(k.ref);
    return typeof ref !== "string" && ref.kind === "quote";
  }
  if (k.where === "pop") return typeof k.key === "string";
  if (k.where === "reply") return typeof k.id === "string" && (k.pop === undefined || typeof k.pop === "string");
  return false;
}

export function takeKept(post: string): Kept | null {
  try {
    const raw = sessionStorage.getItem(KEPT);
    if (!raw) return null;
    const d: unknown = JSON.parse(raw);
    if (!isKept(d) || d.post !== post) return null;
    sessionStorage.removeItem(KEPT);
    return d;
  } catch {
    return null;
  }
}
