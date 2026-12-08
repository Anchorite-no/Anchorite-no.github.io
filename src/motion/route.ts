// 同文档导航：站内链接不整页刷新，在同一个文档里换内容，两页之间相同的东西（data-morph）一路变过去。
//
// 网页的规矩照旧：没有 JS 时是普通链接；Ctrl / ⌘ / Shift / 中键 / target 不接管；浏览器的前进后退和页面里的
// 链接走同一条路；目标页不是这套布局做的（没有 main[data-swap]）、或者取不到，老老实实整页跳过去。
//
// 回列表：文章页上去列表的链接（顶栏的「文章」、站名）在身后就有那一条列表时，不往前再开一份，
// 而是退回那一条（history.go），和浏览器后退是同一条路：列表回到刚才的滚动位置，标题落回刚才那一行，前进还能回到
// 文章。中间在同一篇里跳过的锚点一起跳过。身后没有列表（从搜索、分享的链接直接打开的文章）才往前开，滚到让这一篇
// 那一行露出来。为此每一条历史记着自己是第几条、身后最近的那一条列表是第几条（只看相对的差）。

import { headOf } from "./head.ts";
import { relayout } from "./morph/engine.ts";
import { morphSwap } from "./morph/swap.ts";
import { viaOf, type Via } from "./morph/via.ts";
import { release, yieldScroll } from "./raise.ts";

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

export interface KeyInfo {
  key: string;
  alt: boolean;
  ctrl: boolean;
  meta: boolean;
}

/**
 * 这一下键盘是不是在走焦点：Tab 挪焦点、回车按链接、浏览器的前进后退（Alt ← →，Mac 上 ⌘ [ ] 和 ⌘ ← →）。
 * 滚着读（空格、翻页、方向键、Home、End）、单按修饰键、别的快捷键（Ctrl F 这类）都不算：
 * 按过这些再用鼠标点工具栏的后退、侧滑后退，回到列表时不该画框。纯函数，测试用。
 */
export function drivesFocus(k: KeyInfo): boolean {
  const plain = !k.alt && !k.ctrl && !k.meta;
  if (k.key === "Tab" || k.key === "Enter") return plain;
  const sideways = k.key === "ArrowLeft" || k.key === "ArrowRight";
  if (k.alt && !k.ctrl && !k.meta) return sideways;
  if (k.meta && !k.alt && !k.ctrl) return sideways || k.key === "[" || k.key === "]";
  return false;
}

/** 缓存的键：同一页不同锚点算一页。 */
export function pageKey(url: URL): string {
  return url.pathname.replace(/\/index\.html?$/i, "/") + url.search;
}

/**
 * 要去的栏目在顶栏上在这一个的哪边：1 右边，-1 左边，0 同一个栏目（或者认不出来）。`order` 是顶栏上栏目的顺序。
 * 纯函数，测试用。
 */
export function sideOf(order: string[], from?: string, to?: string): number {
  if (!from || !to || from === to) return 0;
  const a = order.indexOf(from);
  const b = order.indexOf(to);
  if (a < 0 || b < 0) return 0;
  return Math.sign(b - a);
}

/** 一条历史在这一串里的位置：第几条（只看相对的差），身后最近的那一条列表（data-list 的一页）是第几条、哪一页。 */
export interface Trail {
  depth?: number;
  list?: { depth: number; page: string };
}

/**
 * 往前走一步（点链接换页、同一页里跳锚点、浏览器自己跳锚点）以后，新的一条记什么：第几条加一；从列表那一页走出来，
 * 身后最近的列表就是它，不然照抄这一条的。`page` 是正在离开的那一页（pageKey）。纯函数，测试用。
 */
export function stepTrail(here: Trail, page: string, isList: boolean): Trail {
  const depth = (here.depth ?? 0) + 1;
  const list = isList ? { depth: here.depth ?? 0, page } : here.list;
  return list ? { depth, list } : { depth };
}

/**
 * 去 `to` 这一页（pageKey）要不要退回去：身后最近的列表就是它，退回那一条，返回要走的步数（负数）；不然 0，照常往前开。
 * 纯函数，测试用。
 */
export function backTo(here: Trail, to: string): number {
  const list = here.list;
  if (!list || here.depth === undefined || list.page !== to) return 0;
  return Math.min(list.depth - here.depth, 0);
}

/**
 * 往前打开列表时（身后没有它：直接打开的文章）滚到哪，让刚离开的那一篇那一行露出来。`top`、`height` 是那一行在文档里的
 * 位置和高，`from`、`to` 是看得见的那一条（顶栏底下到屏幕底，屏幕坐标），`max` 是最多能滚多少。从顶上就整行看得见
 * 就不滚；不然把它放在看得见的那一条正中。纯函数，测试用。
 */
export function revealAt(top: number, height: number, from: number, to: number, max: number): number {
  if (top + height <= to) return 0;
  const y = top + height / 2 - (from + to) / 2;
  return Math.min(Math.max(y, 0), Math.max(max, 0));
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

function load(url: URL): Promise<Document | null> {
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
      else preloadAssets(d);
    });
  }
  return p;
}

/** 预取的时候就把新页面要用的样式表和脚本一起拉下来，换页时不用再等。 */
function preloadAssets(doc: Document): void {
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
  for (const src of moduleScripts(doc)) {
    if (preloaded.has(src) || ran().has(src)) continue;
    preloaded.add(src);
    const pre = document.createElement("link");
    pre.rel = "modulepreload";
    pre.href = src;
    document.head.append(pre);
  }
}

/** 一页用到的模块脚本（绝对地址）。 */
function moduleScripts(doc: Document): string[] {
  return [...doc.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')].map(
    (s) => new URL(s.getAttribute("src") ?? "", location.href).href,
  );
}

/** 这个文档里已经跑过的模块脚本（绝对地址）：首屏那一页带的，加上换页时补进来的。 */
let imported: Set<string> | null = null;
const ran = (): Set<string> =>
  (imported ??= new Set([...document.querySelectorAll<HTMLScriptElement>("script[src]")].map((s) => s.src)));

/**
 * 新页面用到、这个文档里还没跑过的模块脚本（比如实验室的）在换页之前跑起来：换页、派发 route 事件在同一个任务里，
 * 脚本已经在听，换进来的东西在画出第一帧之前就摆好了，不会先露出没摆好的样子再跳过去。同一个模块在一个文档里
 * 只执行一次，所以脚本自己要在每次换进来时（route 事件）找自己的那一页初始化，见 src/lab/main.ts。
 * 脚本是在旧的一页还显示着的时候执行的：顶层代码不能假设自己的那一页已经在文档里，要等 route 事件再找。
 * 取不到（断网、文件没了）就是 false：这一页在这个文档里跑不起来，交给浏览器整页打开。
 * 等太久（最多 STYLE_WAIT）先换页，脚本到了自己初始化；之后才发现取不到、而这一页还在显示，就整页重新加载它，
 * 不留一页点不动的演示。
 */
async function loadScripts(doc: Document, key: string): Promise<boolean> {
  const todo = moduleScripts(doc).filter((src) => !ran().has(src));
  if (!todo.length) return true;
  let late = false;
  const all = Promise.all(
    todo.map((src) =>
      import(/* @vite-ignore */ src).then(
        () => {
          ran().add(src);
          return true;
        },
        () => false,
      ),
    ),
  ).then((oks) => {
    const ok = oks.every(Boolean);
    if (!ok && late && shown === key) location.reload();
    return ok;
  });
  const wait = new Promise<boolean>((r) =>
    setTimeout(() => {
      late = true;
      r(true);
    }, STYLE_WAIT),
  );
  return Promise.race([all, wait]);
}

interface State extends Trail {
  key?: string;
  scroll?: number;
  /** 离开这一页时是从哪一处走的（见 src/motion/morph/via.ts 的 Via）。 */
  via?: Via;
}

/** 每一条历史各有一个键，滚动位置按键记（每次滚动都记，离开时不用赶）。 */
const positions = new Map<string, number>();
/**
 * 每一条历史离开时是从哪一处走的，按键记（也写进那一条的 state，刷新以后还在）。前进后退走的是当初那一程：
 * 离开一页时按它挑飞的那一处，回到一页时按它落回那一处。
 */
const vias = new Map<string, Via>();
let entry = "";
/** 此刻显示的是哪一页。 */
let shown = "";
/** 导航序号：后来的输入（换页、同一页里的点击和前进后退）作废还在等数据的那一个。 */
let seq = 0;
/** 正在等数据的那个链接（带着「在等」的样子）。 */
let waiting: HTMLAnchorElement | null = null;
/** 首屏这一页还没存进缓存时，存它的办法（空闲时做，或者离开这一页之前补做）。 */
let snapshot: (() => void) | null = null;
/** 此刻这一条历史的位置（见 Trail）和地址。 */
let trail: Trail = {};
let address = "";
/**
 * 已经叫浏览器退回列表、还没退到：这期间再点去列表的链接不再叫一次，不然连点两下会退过头、退出这个站。
 * 退到了（popstate）就放开；一直没退到（出了岔子）过一会儿也放开，不让链接一直点不动。
 */
let backing = 0;
/** 退回去最多等多久（毫秒）就放开。 */
const BACK_WAIT = 1_000;
/**
 * 最近是不是在用键盘走焦点（见 drivesFocus），指针一按下就不算了。换页以后挪过去的焦点只在键盘来的时候画框：
 * 点链接、按后退钮、侧滑后退都分不出是谁发起的，不记的话只能交给浏览器猜，iPhone 上的 WebKit 会猜成要画。
 */
let keyed = false;

/** 浏览器的 Navigation API（有的浏览器没有）：只用到它列出这一串历史的那一点。 */
interface NavLike {
  currentEntry: { index: number } | null;
  entries(): { url: string | null }[];
}

/**
 * 身后那一条列表还在不在：浏览器只留几十条历史，太早的会被删掉，退不到。有 Navigation API 就直接看那一条是不是列表；
 * 没有就只看历史够不够这么多条。
 */
function reachable(steps: number, page: string): boolean {
  const nav = (window as { navigation?: NavLike }).navigation;
  const i = nav?.currentEntry?.index ?? -1;
  if (nav && i >= 0) {
    const url = nav.entries()[i + steps]?.url;
    return !!url && pageKey(new URL(url)) === page;
  }
  return -steps < history.length;
}

const newKey = () => Math.random().toString(36).slice(2, 10);
const state = () => (history.state as State | null) ?? {};
const trailOf = (s: State): Trail => (s.list ? { depth: s.depth, list: s.list } : { depth: s.depth });
/** 此刻显示的这一页是不是列表（data-list）：从它点出去的文章，身后最近的列表就是它。 */
const onList = () => !!document.querySelector("main[data-swap][data-list]");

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
  trail = { ...trailOf(st), depth: st.depth ?? 0 };
  address = location.href;
  positions.set(entry, scrollY);
  if (st.via) vias.set(entry, st.via);
  history.replaceState({ ...st, key: entry, ...trail } satisfies State, "");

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
      // 双击的第二下不算：双击顶栏的「文章」，第一下已经退回列表、回到刚才的位置，第二下落在同一个地方，不是又想回顶上。
      cancelWaiting();
      if (e.detail <= 1) {
        yieldScroll();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      return;
    }
    // 去的是身后的那一条列表：退回去，和浏览器后退同一条路。
    const steps = backTo(trail, pageKey(url));
    if (steps && (backing || reachable(steps, pageKey(url)))) {
      cancelWaiting();
      if (backing) return;
      backing = window.setTimeout(() => (backing = 0), BACK_WAIT);
      history.go(steps);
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

  addEventListener(
    "keydown",
    (e) => (keyed ||= drivesFocus({ key: e.key, alt: e.altKey, ctrl: e.ctrlKey, meta: e.metaKey })),
    { capture: true, passive: true },
  );
  addEventListener("pointerdown", () => (keyed = false), { capture: true, passive: true });

  addEventListener("popstate", (e) => {
    clearTimeout(backing);
    backing = 0;
    const s = (e.state as State | null) ?? {};
    const left = entry;
    const was = trail.depth ?? 0;
    entry = s.key ?? newKey();
    if (s.via) vias.set(entry, s.via);
    if (s.key) trail = trailOf(s);
    else {
      // 没有键的是浏览器自己跳锚点（正文里的脚注、手写的 # 链接）刚开的一条：照往前走一步记。
      // 跳的就是此刻这个地址时，浏览器是把这一条换掉，不是新开一条，第几条不变。
      if (location.href !== address) trail = stepTrail(trail, shown, onList());
      history.replaceState({ ...s, key: entry, ...trail }, "");
    }
    address = location.href;
    const url = new URL(location.href);
    const target = positions.get(entry) ?? s.scroll;
    if (pageKey(url) === shown) {
      // 同一页里的锚点前进后退：作废还在等的导航，不换页，只滚动。怎么滚过去的就怎么滚回来（来去同路）：
      // 这一页有自己的滚法（setScroller）就交给它，没有就用浏览器的平滑滚动。
      cancelWaiting();
      yieldScroll();
      if (typeof target === "number") {
        if (!scroller?.(target)) window.scrollTo({ top: target, behavior: "smooth" });
      } else document.getElementById(hashId(url.hash))?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    // 一程只走过一条边（从 A 点到 B），记录记在 A 上：前进（A → B）用离开 A 时从哪一处走的，后退（B → A）用回到 A 时落回哪一处。
    // 另一头那一页记着的是它去别处的那一程，和这一程无关，不传。
    const forward = (trail.depth ?? 0) > was;
    void go(url, {
      push: false,
      scroll: target ?? 0,
      leftBy: forward ? vias.get(left) : undefined,
      cameBy: forward ? undefined : vias.get(entry),
    });
  });
}

async function go(
  url: URL,
  how: { push: boolean; scroll?: number; from?: HTMLAnchorElement; leftBy?: Via; cameBy?: Via },
): Promise<void> {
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
  // 新页面的样式表到了再换：不然先排出来的是没样式的样子，标题量到的目标位置也不对。脚本也先跑起来（见 loadScripts）。
  const [, scripts] = await Promise.all([loadStyles(doc), loadScripts(doc, pageKey(url))]);
  if (id !== seq) return;
  if (!scripts) {
    location.assign(url.href);
    return;
  }

  history.scrollRestoration = "manual";
  snapshot?.();
  // 往前点开的：记下这一页是从哪一处走的（点的那个链接），这一程按它挑飞的那一处，后退回来按它落回去。
  let leftBy = how.leftBy;
  if (how.push) {
    leftBy = from ? viaOf(main, from) : undefined;
    if (leftBy) vias.set(entry, leftBy);
    else vias.delete(entry);
    positions.set(entry, scrollY);
    history.replaceState({ ...state(), scroll: scrollY, via: leftBy }, "");
    entry = newKey();
    trail = stepTrail(trail, shown, onList());
    history.pushState({ key: entry, scroll: 0, ...trail } satisfies State, "", url.href);
    address = location.href;
  }
  done();

  const leaving = shown;
  shown = pageKey(url);
  updateMeta(doc);
  // 换栏目时整页按顶栏上的方向挪：顶栏上栏目的顺序就是一张地图。
  const order = [...document.querySelectorAll<HTMLElement>("[data-nav] [data-section]")].map((a) => a.dataset.section ?? "");
  // 评论区还在长、页面还跟着挤（src/motion/raise.ts）：换页了，滚动归新的这一页。
  release();
  const moved = morphSwap(main, () => document.importNode(next, true), {
    leaving,
    coming: shown,
    leftBy,
    cameBy: how.cameBy,
    side: sideOf(order, main.dataset.section, next.dataset.section),
    scroll: () => {
      const anchor = how.push && url.hash ? document.getElementById(hashId(url.hash)) : null;
      if (anchor) return anchorTop(anchor);
      if (how.scroll !== undefined) return how.scroll;
      return how.push ? rowOf(leaving) : 0;
    },
  });

  // 焦点：回到列表时落在刚才那一行的链接上；进了文章落在标题上（读屏会念出来）。不滚动。
  // 框画不画由这一程是不是键盘来的定（见 keyed）；标题那边 CSS 里一律不画（global.css）。
  // focusVisible 还没进 TypeScript 自带的类型；Chrome 144、Safari 18.4、Firefox 104 起认它。
  const incoming = document.querySelector<HTMLElement>("main[data-swap]");
  const row = moved.map((m) => m.closest("a")).find((a) => a && incoming?.contains(a));
  const focus = row ?? incoming?.querySelector<HTMLElement>("h1") ?? incoming;
  if (focus) {
    if (!row && !focus.hasAttribute("tabindex")) focus.setAttribute("tabindex", "-1");
    const options: FocusOptions & { focusVisible?: boolean } = { preventScroll: true, focusVisible: keyed };
    focus.focus(options);
  }

  dispatchEvent(new CustomEvent("route", { detail: url }));
}

declare global {
  interface WindowEventMap {
    /** 换页完成了：新的一页已经在文档里，焦点也放好了。detail 是新的网址。 */
    route: CustomEvent<URL>;
  }
}

/**
 * 换页完成了（新的一页已经在文档里）叫 `fn`。常驻的东西靠它跟上新的一页；只在某种页面上有的（文章左边的轴、评论、
 * 实验室）每次找一下此刻的那一页，是它的就接上。新页面放进文档之前要先摆好的，挂在 src/motion/morph/swap.ts 的 onArrive 上。
 */
export function onRoute(fn: () => void): void {
  addEventListener("route", () => fn());
}

/**
 * 往前打开的是列表（身后没有它，比如直接打开的文章点了顶栏的「文章」）：滚到让刚离开的那一篇那一行露出来，标题看得见就飞回去。
 * 不是列表、或者列表里没有那一篇，就是顶上。新页面已经排好、还没滚的时候量。
 */
function rowOf(leaving: string): number {
  const main = document.querySelector<HTMLElement>("main[data-swap][data-list]");
  const row = main && [...main.querySelectorAll<HTMLAnchorElement>("a[href]")].find((a) => pageKey(new URL(a.href)) === leaving);
  if (!row) return 0;
  const r = row.getBoundingClientRect();
  const pad = headOf();
  const view = document.documentElement.clientHeight;
  return revealAt(r.top + scrollY, r.height, pad, view, document.documentElement.scrollHeight - view);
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

/**
 * 跳到这个锚点要滚到哪：和浏览器自己跳锚点一样，让开吸顶的顶栏（html 的 scroll-padding-top）和它自己的
 * scroll-margin-top，不停在顶栏底下。
 */
export function anchorTop(el: Element): number {
  const pad = headOf();
  const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
  return el.getBoundingClientRect().top + scrollY - pad - margin;
}

/**
 * 同一页里跳到锚点（比如文章侧边轴上的一横）：和浏览器跳锚点一样记一条历史，前进后退能回到跳之前的地方。
 * 这里只记历史，滚过去由调用的人自己画（轴上亮的那一横按行走弹簧，页面跟着它滚）。`top` 是要滚到的位置。
 * 历史的键和滚动位置照这里的规矩记（不然跳之后的滚动会记到跳之前那一条上，后退就回不到原处）。
 */
export function pushJump(id: string, top: number): void {
  cancelWaiting();
  positions.set(entry, scrollY);
  history.replaceState({ ...state(), scroll: scrollY }, "");
  entry = newKey();
  trail = stepTrail(trail, shown, onList());
  positions.set(entry, top);
  history.pushState({ key: entry, scroll: top, ...trail } satisfies State, "", `#${encodeURIComponent(id)}`);
  address = location.href;
}

/**
 * 同一页里前进后退要滚到 `top` 时谁来滚：这一页有自己的滚法（文章侧边的轴：和点过去时同一条路滚回来）就交给它，
 * 它接下了返回 true；没有就用浏览器自己的平滑滚动。
 */
let scroller: ((top: number) => boolean) | null = null;
export function setScroller(fn: ((top: number) => boolean) | null): void {
  scroller = fn;
}
