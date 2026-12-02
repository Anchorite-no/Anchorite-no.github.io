// 同文档导航：站内链接不整页刷新，在同一个文档里换内容，两页之间相同的东西（data-morph）一路变过去。
//
// 网页的规矩照旧：没有 JS 时是普通链接；Ctrl / ⌘ / Shift / 中键 / target 不接管；浏览器的前进后退和页面里的
// 链接走同一条路；目标页不是这套布局做的（没有 main[data-swap]）、或者取不到，老老实实整页跳过去。

import { morphSwap, relayout } from "./morph.ts";

export interface ClickInfo {
  button: number;
  meta: boolean;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  defaultPrevented: boolean;
}

export interface LinkInfo {
  href: string;
  target: string;
  download: boolean;
}

/** 取一页最多等多久（毫秒）：过了就整页跳过去，让浏览器自己处理（它有加载指示和停止按钮）。 */
const FETCH_TIMEOUT = 10_000;
/** 新页面的样式表最多等多久（毫秒）才换页：等不到也换，不能一直卡着。 */
const STYLE_WAIT = 3_000;

/** 这一下点击要不要接管，接管的话去哪。纯函数，测试用。 */
export function shouldHandle(click: ClickInfo, link: LinkInfo, here: string): URL | null {
  if (click.defaultPrevented || click.button !== 0) return null;
  if (click.meta || click.ctrl || click.shift || click.alt) return null;
  if (link.download || (link.target && link.target !== "_self")) return null;
  let url: URL;
  try {
    url = new URL(link.href, here);
  } catch {
    return null;
  }
  const cur = new URL(here);
  if (url.origin !== cur.origin) return null;
  // 同一页里跳锚点：交给浏览器。
  if (url.pathname === cur.pathname && url.search === cur.search && url.hash) return null;
  // 不是页面的东西（RSS、图片、文件）：交给浏览器。
  if (/\.[a-z0-9]+$/i.test(url.pathname) && !/\.html?$/i.test(url.pathname)) return null;
  return url;
}

/** 缓存的键：同一页不同锚点算一页。 */
export function pageKey(url: URL): string {
  return url.pathname.replace(/\/index\.html?$/i, "/") + url.search;
}

/** 锚点名：坏掉的百分号编码就用原样。 */
export function hashId(hash: string): string {
  const raw = hash.replace(/^#/, "");
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

const cache = new Map<string, Promise<Document | null>>();
const preloaded = new Set<string>();

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

export function load(url: URL): Promise<Document | null> {
  const k = pageKey(url);
  let p = cache.get(k);
  if (!p) {
    p = fetch(url.href, { headers: { accept: "text/html" }, signal: AbortSignal.timeout(FETCH_TIMEOUT) })
      .then((r) => (r.ok && (r.headers.get("content-type") ?? "").includes("text/html") ? r.text() : null))
      .then((html) => (html ? parse(html) : null))
      .catch(() => null);
    cache.set(k, p);
    void p.then((d) => {
      if (!d) cache.delete(k);
      else preloadStyles(d);
    });
  }
  return p;
}

/** 预取的时候就把新页面要用的样式表一起拉下来，换页时不用再等。 */
function preloadStyles(doc: Document): void {
  for (const l of doc.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')) {
    const href = new URL(l.getAttribute("href") ?? "", location.href).href;
    if (preloaded.has(href) || document.head.querySelector(`link[rel="stylesheet"][href="${l.getAttribute("href")}"]`)) continue;
    preloaded.add(href);
    const pre = document.createElement("link");
    pre.rel = "preload";
    pre.as = "style";
    pre.href = href;
    document.head.append(pre);
  }
}

interface State {
  key?: string;
  scroll?: number;
}

/** 每一条历史各有一个键，滚动位置按键记（每次滚动都记，离开时不用赶）。 */
const positions = new Map<string, number>();
let entry = "";
/** 此刻显示的是哪一页。 */
let shown = "";
/** 导航序号：后来的输入（换页、同一页里的点击和前进后退）作废还在等数据的那一个。 */
let seq = 0;
/** 正在等数据的那个链接（带着「在等」的样子）。 */
let waiting: HTMLAnchorElement | null = null;
/** 首屏这一页还没存进缓存时，存它的办法（空闲时做，或者离开这一页之前补做）。 */
let snapshot: (() => void) | null = null;

const newKey = () => Math.random().toString(36).slice(2, 10);
const state = () => (history.state as State | null) ?? {};

/** 作废还在等数据的导航，撤掉那个链接「在等」的样子。 */
function cancelWaiting(): void {
  seq++;
  waiting?.removeAttribute("data-pending");
  waiting = null;
}

/** 首屏这一页的一份拷贝（克隆头和 main，比整页序列化再解析便宜得多），去掉按着、在等的标记。 */
function copyOfThisPage(): Document {
  const doc = document.implementation.createHTMLDocument(document.title);
  doc.head.replaceWith(doc.importNode(document.head, true));
  const main = document.querySelector("main[data-swap]");
  if (main) doc.body.append(doc.importNode(main, true));
  for (const el of doc.querySelectorAll("[data-pressed], [data-pending]")) {
    el.removeAttribute("data-pressed");
    el.removeAttribute("data-pending");
  }
  return doc;
}

export function initRouter(): void {
  if (!document.querySelector("main[data-swap]")) return;
  const first = pageKey(new URL(location.href));
  shown = first;
  // 首屏这一页也进缓存，之后后退回来不用再取。空闲时再做，不压在第一次点击上；离开之前没做完就当场补上。
  snapshot = () => {
    snapshot = null;
    if (shown === first && !cache.has(first)) cache.set(first, Promise.resolve(copyOfThisPage()));
  };
  const idle = window.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 200));
  idle(() => snapshot?.());

  // 刷新、从别处后退回来：滚动位置交给浏览器自己恢复（它等页面撑开再恢复，比脚本靠谱）。
  // 页面里的换页由这里自己管：加载完以后再切成手动，离开这一页时切回自动。
  const manual = () => {
    history.scrollRestoration = "manual";
  };
  if (document.readyState === "complete") setTimeout(manual);
  else addEventListener("load", () => setTimeout(manual), { once: true });
  addEventListener("pagehide", () => {
    history.replaceState({ ...state(), scroll: scrollY }, "");
    history.scrollRestoration = "auto";
  });
  addEventListener("pageshow", (e) => {
    if (e.persisted) manual();
  });

  const st = state();
  entry = st.key ?? newKey();
  positions.set(entry, scrollY);
  history.replaceState({ ...st, key: entry } satisfies State, "");

  let saving = 0;
  addEventListener(
    "scroll",
    () => {
      positions.set(entry, scrollY);
      clearTimeout(saving);
      saving = window.setTimeout(() => history.replaceState({ ...state(), scroll: scrollY }, ""), 150);
    },
    { passive: true },
  );

  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.("a[href]");
    if (!(a instanceof HTMLAnchorElement)) return;
    const url = shouldHandle(
      {
        button: e.button,
        meta: e.metaKey,
        ctrl: e.ctrlKey,
        shift: e.shiftKey,
        alt: e.altKey,
        defaultPrevented: e.defaultPrevented,
      },
      { href: a.href, target: a.target, download: a.hasAttribute("download") },
      location.href,
    );
    if (!url) return;
    e.preventDefault();
    if (pageKey(url) === shown) {
      // 点的就是这一页：作废还在等的导航，回到顶上（浏览器自己的平滑滚动，用户随时能接管）。
      cancelWaiting();
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    void go(url, { push: true, from: a });
  });

  // 意图预取：指针移上去、按下、键盘聚焦时就开始取，点下去的时候多半已经到了。
  const prefetch = (e: Event) => {
    const a = (e.target as Element | null)?.closest?.("a[href]");
    if (!(a instanceof HTMLAnchorElement)) return;
    const url = shouldHandle(
      { button: 0, meta: false, ctrl: false, shift: false, alt: false, defaultPrevented: false },
      { href: a.href, target: a.target, download: a.hasAttribute("download") },
      location.href,
    );
    if (url) void load(url);
  };
  document.addEventListener("pointerover", prefetch, { passive: true });
  document.addEventListener("pointerdown", prefetch, { passive: true });
  document.addEventListener("focusin", prefetch);

  addEventListener("popstate", (e) => {
    const s = (e.state as State | null) ?? {};
    entry = s.key ?? newKey();
    if (!s.key) history.replaceState({ ...s, key: entry }, "");
    const url = new URL(location.href);
    const target = positions.get(entry) ?? s.scroll;
    if (pageKey(url) === shown) {
      // 同一页里的锚点前进后退：作废还在等的导航，不换页，只滚动。
      cancelWaiting();
      if (typeof target === "number") window.scrollTo(0, target);
      else document.getElementById(hashId(url.hash))?.scrollIntoView();
      return;
    }
    void go(url, { push: false, scroll: target ?? 0 });
  });
}

async function go(url: URL, how: { push: boolean; scroll?: number; from?: HTMLAnchorElement }): Promise<void> {
  cancelWaiting();
  const id = seq;
  // 点下去了、数据还没到：这个链接保持一个「在等」的样子。只有自己还是当前的导航时才撤掉它。
  const from = how.from ?? null;
  waiting = from;
  from?.setAttribute("data-pending", "");
  const done = () => {
    if (id !== seq) return;
    from?.removeAttribute("data-pending");
    waiting = null;
  };

  const doc = await load(url);
  if (id !== seq) return;
  const next = doc?.querySelector<HTMLElement>("main[data-swap]");
  const main = document.querySelector<HTMLElement>("main[data-swap]");
  if (!doc || !next || !main) {
    location.assign(url.href);
    return;
  }
  // 新页面的样式表到了再换：不然先排出来的是没样式的样子，标题量到的目标位置也不对。
  await loadStyles(doc);
  if (id !== seq) return;

  history.scrollRestoration = "manual";
  snapshot?.();
  if (how.push) {
    positions.set(entry, scrollY);
    history.replaceState({ ...state(), scroll: scrollY }, "");
    entry = newKey();
    history.pushState({ key: entry, scroll: 0 } satisfies State, "", url.href);
  }
  done();

  const leaving = shown;
  shown = pageKey(url);
  updateMeta(doc);
  const moved = morphSwap(main, () => document.importNode(next, true), {
    leaving,
    coming: shown,
    scroll: () => {
      const anchor = how.push && url.hash ? document.getElementById(hashId(url.hash)) : null;
      return anchor ? anchor.getBoundingClientRect().top + scrollY : (how.scroll ?? 0);
    },
  });

  // 焦点：回到列表时落在刚才那一行的链接上；进了文章落在标题上（读屏会念出来）。不滚动。
  const incoming = document.querySelector<HTMLElement>("main[data-swap]");
  const row = moved.map((m) => m.closest("a")).find((a) => a && incoming?.contains(a));
  const focus = row ?? incoming?.querySelector<HTMLElement>("h1") ?? incoming;
  if (focus) {
    if (!row && !focus.hasAttribute("tabindex")) focus.setAttribute("tabindex", "-1");
    focus.focus({ preventScroll: true });
  }

  dispatchEvent(new CustomEvent("route", { detail: url }));
}

/** 新页面用到、这一页还没有的样式补进来，等外链的样式表加载完（最多等 STYLE_WAIT）。旧样式不拿掉。 */
function loadStyles(doc: Document): Promise<void> {
  const sig = (n: Element) =>
    n.tagName === "LINK"
      ? `L:${new URL(n.getAttribute("href") ?? "", location.href).href}`
      : `S:${n.getAttribute("data-vite-dev-id") ?? n.textContent ?? ""}`;
  const have = new Set([...document.head.querySelectorAll('link[rel="stylesheet"], style')].map(sig));
  const waits: Promise<void>[] = [];
  for (const n of doc.head.querySelectorAll('link[rel="stylesheet"], style')) {
    if (have.has(sig(n))) continue;
    const node = document.importNode(n, true);
    if (node instanceof HTMLLinkElement) {
      waits.push(
        new Promise((res) => {
          // 等太久先换了页、样式表后来才到：排版变了，正在动的东西重新量目标。
          node.addEventListener(
            "load",
            () => {
              res();
              relayout();
            },
            { once: true },
          );
          node.addEventListener("error", () => res(), { once: true });
        }),
      );
    }
    document.head.append(node);
  }
  if (!waits.length) return Promise.resolve();
  return Promise.race([Promise.all(waits).then(() => undefined), new Promise<void>((r) => setTimeout(r, STYLE_WAIT))]);
}

/** 标题和描述换成新页面的。 */
function updateMeta(doc: Document): void {
  document.title = doc.title;
  const desc = doc.querySelector<HTMLMetaElement>('meta[name="description"]');
  const mine = document.querySelector<HTMLMetaElement>('meta[name="description"]');
  if (desc && mine) mine.content = desc.content;
  else if (desc) document.head.append(document.importNode(desc, true));
  else mine?.remove();
}
