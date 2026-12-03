// 读到哪了：顶栏下沿一条细线，按读过的比例从左往右长。只在文章页上有（看正文 .prose 在不在）。
//
// - 读到正文的结尾（正文的底边到了屏幕底边）算读完，页尾不算。整篇在一屏里放得下的，一直是 0，看不见。
// - 平时跟着滚动一比一走：滚动是手在拿着页面，线是页面位置的另一种画法，不加弹簧的延迟。
// - 换页（进文章、回列表、换一篇）时顶栏不换，这条线也还是同一条（第 1 条）：从旧页上的长度用弹簧走到新页上的长度，
//   回列表时缩回去（第 3 条）。弹簧追上了再交回给滚动；半路又换页，从此刻的长度和速度接着走（第 4、5 条）。
// - 只是给眼睛看的，读屏不念；打印不印（global.css）。
// 没有 JS 就没有这条线：它只是附加的，不影响读。

import { boost, feel } from "../motion/feel.ts";
import { run, type Tick } from "../motion/loop.ts";
import { Spring } from "../motion/spring.ts";

/** 读了几成：滚了多远 ÷ 滚到正文底边碰到屏幕底边要滚多远。 */
export function readFraction(scrolled: number, proseBottom: number, viewport: number): number {
  const room = proseBottom - viewport;
  if (room <= 0) return 0;
  return Math.min(Math.max(scrolled / room, 0), 1);
}

export function initProgress(): void {
  const head = document.querySelector<HTMLElement>(".site-head");
  if (!head) return;
  const line = document.createElement("span");
  line.className = "read-progress";
  line.setAttribute("aria-hidden", "true");
  head.append(line);

  /** 此刻该多长（像素）。在组里的文章上是 0：那里换成分段的那条（src/site/series-line.ts）。 */
  const goal = (): number => {
    const prose = document.querySelector("main[data-swap] .prose");
    if (!prose || document.querySelector("main[data-swap] template[data-series]")) return 0;
    const bottom = prose.getBoundingClientRect().bottom + scrollY;
    return readFraction(scrollY, bottom, innerHeight) * line.clientWidth;
  };

  // 线有多长。跟着滚动时直接等于该有的长度；换页时用弹簧走过去（springing）。
  const len = new Spring(goal());
  let springing = false;

  const paint = () => {
    const w = line.clientWidth;
    line.style.scale = `${w > 0 ? Math.max(len.x, 0) / w : 0} 1`;
  };

  const tick: Tick = (dt) => {
    const to = goal();
    const f = feel();
    len.step(to, f.move * boost(), dt, { aim: f.aim / boost() });
    if (len.settled(to, 0.5)) {
      springing = false;
      len.hold(to);
      paint();
      return false;
    }
    paint();
    return true;
  };

  const follow = () => {
    if (springing) return;
    len.hold(goal());
    paint();
  };

  addEventListener("scroll", follow, { passive: true });
  addEventListener("resize", follow);
  // 不滚也会变：折叠块开收、代码折行、图片加载完，正文变长变短。
  const body = document.querySelector(".site-body");
  if (body) new ResizeObserver(follow).observe(body);

  addEventListener("route", () => {
    const to = goal();
    // 正在走又换了页，往回走（瞄准点不在此刻到新目标这一段上）：瞄准点从此刻出发，速度接着。
    if (springing && (len.aim - len.x) * (to - len.aim) < 0) len.release(len.v);
    springing = true;
    run(tick);
  });

  paint();
}
