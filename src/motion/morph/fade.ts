// 换页时整页和新内容的透明度：离开的一页原地淡掉（leave），拿回来的一页从此刻的透明度接着变回来（appear），
// 新页面里标了 data-enter 的东西淡入、从下面升上来（enter）。

import { boost, moveAim, moveFreq, ROUTE } from "../feel.ts";
import { run } from "../loop.ts";
import { Spring } from "../spring.ts";

/** 正在离开的一页：整块留在屏幕上原来的地方淡掉。半路又要回到这一页，就把它拿回来，不再导入一份新的。 */
export interface Leaving {
  layer: HTMLElement;
  main: HTMLElement;
  o: Spring;
  taken: boolean;
}

/** 正在离开的页面，按页面认。 */
export const leavingPages = new Map<string, Leaving>();

export function leave(gone: Leaving, key: string): void {
  run((dt) => {
    if (gone.taken) return false;
    gone.o.step(0, ROUTE.leave * boost(), dt, { aim: 0 });
    gone.layer.style.opacity = String(Math.max(gone.o.x, 0));
    if (gone.o.x < 0.01) {
      gone.layer.remove();
      if (leavingPages.get(key) === gone) leavingPages.delete(key);
      return false;
    }
    return true;
  });
}

/** 每一页自己的透明度此刻由谁管（appear 的那根弹簧）：换了人，原来那个下一帧就退出，不会两个一起写。 */
export const showing = new WeakMap<HTMLElement, Spring>();

/** 拿回来的一页（或者换栏目整页进来的一页）：透明度从此刻（连同速度）接着变到 1。 */
export function appear(main: HTMLElement, o: Spring): void {
  showing.set(main, o);
  run((dt) => {
    if (showing.get(main) !== o) return false;
    o.step(1, ROUTE.leave * boost(), dt, { aim: 0 });
    if (o.settled(1, 0.002)) {
      main.style.removeProperty("opacity");
      showing.delete(main);
      return false;
    }
    main.style.opacity = String(Math.min(Math.max(o.x, 0), 1));
    return true;
  });
}

/**
 * 升上来：淡入，同时从下面升上来。行内的东西（不能 translate，也不该变成行内块挡住 Ctrl F）只淡入。
 * 透明度和离开的那一页用同一个快慢、出手起步：离开的是 (1 + ωt)e^(-ωt)，进来的是 1 - e^(-ωt)，
 * 两边加起来任何时刻都不少于 1，交接的时候页面不会空一下。
 */
export function enter(el: HTMLElement): void {
  const rise = getComputedStyle(el).display !== "inline";
  const o = new Spring(0);
  o.launch(1, ROUTE.leave * boost());
  const y = new Spring(rise ? ROUTE.rise : 0);
  el.style.opacity = "0";
  if (rise) el.style.translate = `0 ${ROUTE.rise}px`;
  run((dt) => {
    o.step(1, ROUTE.leave * boost(), dt, { aim: 0 });
    y.step(0, moveFreq(), dt, moveAim());
    if (o.settled(1, 0.002) && y.settled(0, 0.05)) {
      el.style.removeProperty("opacity");
      el.style.removeProperty("translate");
      return false;
    }
    el.style.opacity = String(Math.min(Math.max(o.x, 0), 1));
    if (rise) el.style.translate = `0 ${y.x.toFixed(2)}px`;
    return true;
  });
}
