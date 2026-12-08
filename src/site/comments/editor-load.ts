// 写评论的编辑器（editor.ts）的代码：单独一个分包，第一次要写时才拿，读者可能要写时先在空下来的时候拿过来。
// 还有「按着的时候等松手再做」：写评论的框焦点离开后要等松手再收（compose.ts）。
// 这里的全局监听在 import 时挂一次，所有写评论的框共用。

/** 探网站连不连得上，等多久（毫秒）。 */
const REACH_TIMEOUT = 4000;
/** 先拿编辑器的代码：浏览器空下来最多等多久（毫秒）；没有 requestIdleCallback 的浏览器隔多久拿（毫秒）。 */
const IDLE = { timeout: 2000, fallback: 300 };
/** 滚动停了多久（毫秒）才算停下来、可以去拿。 */
const SCROLL_QUIET = 250;

/** 网站连得上吗：编辑器没加载出来以后，分清是断网了还是网站更新过、旧的代码没了。 */
export async function reachable(): Promise<boolean> {
  try {
    await fetch(location.href, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(REACH_TIMEOUT) });
    return true;
  } catch {
    return false;
  }
}

/** 编辑器的代码只加载一次，大家共用。 */
let loading: Promise<typeof import("./editor.ts")> | null = null;
/** 加载失败（断网、部署后旧的分包没了）就忘掉这次，下次再点重新拿。 */
export const loadEditor = () =>
  (loading ??= import("./editor.ts").catch((e) => {
    loading = null;
    throw e;
  }));

/**
 * 读者可能要写了（选了字出小条、手靠近了框、评论区快到屏幕里了）：先把编辑器的代码拿过来，展开时不用等。
 * 拿和跑这一大包（Tiptap、ProseMirror、KaTeX）要占主线程好几帧：放到浏览器空下来的时候，正在滚就等滚停了再拿，
 * 不拖慢首屏和滚动（阅读第一）。真要写的时候（点开框）不等，直接拿。
 */
let still = 0;

/** 有一根手指或者鼠标键还按着；等松手的事。 */
let pressing = false;
let waiting: (() => void)[] = [];
/** 松手了：等着的都做掉。有的按法等不到 pointerup（按在滚动条上、按着切走窗口），鼠标不带键地动了、窗口失焦也算松手，不一直卡着。 */
const released = () => {
  pressing = false;
  const w = waiting;
  waiting = [];
  for (const fn of w) fn();
};
const opts = { capture: true, passive: true };
addEventListener("pointerdown", () => (pressing = true), opts);
addEventListener("pointerup", released, opts);
addEventListener("pointercancel", released, opts);
addEventListener("pointermove", (e) => pressing && !e.buttons && released(), opts);
addEventListener("blur", released);

/** 按着的时候等松手（点完）再做 `fn`，没按着就当场做。 */
export function afterPress(fn: () => void): void {
  if (!pressing) return fn();
  waiting.push(fn);
}

let lastScroll = 0;
addEventListener("scroll", () => (lastScroll = Date.now()), { passive: true, capture: true });
export function preloadEditor(): void {
  if (loading || still) return;
  const idle = (f: () => void) => ("requestIdleCallback" in window ? requestIdleCallback(f, { timeout: IDLE.timeout }) : setTimeout(f, IDLE.fallback));
  const kick = () => {
    const quiet = Date.now() - lastScroll;
    if (quiet < SCROLL_QUIET) {
      still = window.setTimeout(kick, SCROLL_QUIET - quiet);
      return;
    }
    still = 0;
    idle(() => void loadEditor().catch(() => {}));
  };
  still = window.setTimeout(kick, 0);
}
