// 同文档导航里不碰页面的判断：这一下点击接不接管、两页在顶栏上谁在哪边、历史里身后的列表在第几条、
// 新页面滚到哪。都是给输入看输出，测试在 logic.test.ts；路由器本身在 router.ts。
// 开头还登记了导航和各处脚本之间对接用的字符串（此刻的那一页、历史里记的键）。

/**
 * 此刻的那一页：布局（src/layouts/Site.astro）里的 main，换页时只换它，顶栏不换。换页引擎（src/motion/morph/swap.ts）
 * 把 data-swap 从离开的那一页挪到进来的那一页，所以按它找到的总是此刻的那一页。只在某种页面上有的东西从它里面找。
 */
export const PAGE = "main[data-swap]";

/** `root` 里此刻的那一页（默认是这个文档；也可以是取回来的另一页）。 */
export function pageMain(root: ParentNode = document): HTMLElement | null {
  return root.querySelector<HTMLElement>(PAGE);
}

/**
 * 历史记录里记「哪几组开着」的键（src/site/groups.ts）。文章页轴后面的内联脚本（src/pages/posts/[slug].astro）
 * 在模块脚本跑之前就照它把目录打开，构建时从这里取。
 */
export const OPEN_GROUPS = "open";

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
