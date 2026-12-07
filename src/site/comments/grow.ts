// 新出来的一条（刚发的评论、打开的回复框）从 0 高长到自己的高：框每一帧真的变高，下面的东西被它推着走、
// 速度和它的下沿一样（和折叠块一个说法，src/site/fold.ts）。里面的字不动，动的是能看见的范围。
// 半路又要收（回复框点了取消）：从此刻的高度和速度掉头。
// 读到底了再长：页面的底贴着屏幕的底，上面的东西被它往上挤（src/motion/raise.ts）。

import { boost, feel } from "../../motion/feel.ts";
import { run } from "../../motion/loop.ts";
import { Raise } from "../../motion/raise.ts";
import { Spring } from "../../motion/spring.ts";

interface Growing {
  h: Spring;
  goal: 0 | 1;
  done?: () => void;
  /** 这一程滚动跟不跟、跟几成。 */
  raise: Raise;
}

const growing = new Map<HTMLElement, Growing>();

const tick = (dt: number): boolean => {
  const f = feel();
  for (const [el, g] of growing) {
    if (!el.isConnected) {
      g.raise.done();
      growing.delete(el);
      continue;
    }
    const to = g.goal ? el.scrollHeight : 0;
    g.h.step(to, f.move * boost(), dt, { aim: f.aim / boost() });
    if (g.h.settled(to, 0.3)) {
      growing.delete(el);
      el.style.removeProperty("height");
      el.style.removeProperty("overflow");
      if (!g.goal) el.hidden = true;
      g.raise.at(el.getBoundingClientRect().height);
      g.raise.done();
      g.done?.();
    } else {
      const h = Math.max(0, g.h.x);
      el.style.height = `${h.toFixed(2)}px`;
      g.raise.at(h);
    }
  }
  return growing.size > 0;
};

/** el 从现在的高度长到自己的高（goal 1）或收到 0 再藏起来（goal 0）。done：到了以后。 */
export function grow(el: HTMLElement, goal: 0 | 1 = 1, done?: () => void): void {
  let g = growing.get(el);
  if (g) {
    // 掉头：位置和速度接着，瞄准点从此刻出发。滚动还在跟着的，是同一程，接着按原来那几成走（原路回去）。
    g.h.release(g.h.v);
    g.goal = goal;
    g.done = done;
    if (!g.raise.following()) {
      g.raise.done();
      g.raise = new Raise(el, Math.max(0, g.h.x), goal ? el.scrollHeight : 0);
    }
  } else {
    const from = el.hidden ? 0 : goal ? 0 : el.getBoundingClientRect().height;
    el.hidden = false;
    el.style.overflow = "clip";
    el.style.height = `${from}px`;
    g = { h: new Spring(from), goal, done, raise: new Raise(el, from, goal ? el.scrollHeight : 0) };
    growing.set(el, g);
  }
  run(tick);
}
