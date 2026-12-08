// 这一篇读了几成。顶栏下沿的进度线（progress.ts）和组的那条线（series-line.ts）画的是同一个数：都从这里取，
// 该重画的时候也都由这里叫。

import { PAGE } from "../nav/logic.ts";

/** 读了几成：滚了多远 ÷ 滚到正文底边碰到屏幕底边要滚多远。 */
export function readFraction(scrolled: number, proseBottom: number, viewport: number): number {
  const room = proseBottom - viewport;
  if (room <= 0) return 0;
  return Math.min(Math.max(scrolled / room, 0), 1);
}

/** 此刻这一页的正文；不是文章页就没有。 */
export const prose = (): Element | null => document.querySelector(`${PAGE} .prose`);

/** 此刻读了几成；不是文章页是 0。 */
export function readNow(): number {
  const p = prose();
  if (!p) return 0;
  return readFraction(scrollY, p.getBoundingClientRect().bottom + scrollY, innerHeight);
}

const followers: (() => void)[] = [];

/**
 * 「读了几成」可能变了的时候叫 `fn`：滚动、窗口变了；不滚也会变的（折叠块开收、代码折行、图片加载完，正文变长变短）。
 * 几处来挂，监听只装一套，按挂的先后叫。
 */
export function onReading(fn: () => void): void {
  followers.push(fn);
  if (followers.length > 1) return;
  const all = () => {
    for (const f of followers) f();
  };
  addEventListener("scroll", all, { passive: true });
  addEventListener("resize", all);
  const body = document.querySelector(".site-body");
  if (body) new ResizeObserver(all).observe(body);
}
