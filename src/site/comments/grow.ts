// 新出来的一条（刚发的评论、打开的回复框）从 0 高长到自己的高：框每一帧真的变高，下面的东西被它推着走、
// 速度和它的下沿一样（和折叠块一个说法，src/site/fold.ts）。里面的字不动，动的是能看见的范围。
// 半路又要收（回复框点了取消）：从此刻的高度和速度掉头。

import { boost, feel } from "../../motion/feel.ts";
import { run } from "../../motion/loop.ts";
import { Spring } from "../../motion/spring.ts";

interface Growing {
  h: Spring;
  goal: 0 | 1;
  done?: () => void;
}

const growing = new Map<HTMLElement, Growing>();

const tick = (dt: number): boolean => {
  const f = feel();
  for (const [el, g] of growing) {
    if (!el.isConnected) {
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
      g.done?.();
    } else {
      el.style.height = `${Math.max(0, g.h.x).toFixed(2)}px`;
    }
  }
  return growing.size > 0;
};

/** el 从现在的高度长到自己的高（goal 1）或收到 0 再藏起来（goal 0）。done：到了以后。 */
export function grow(el: HTMLElement, goal: 0 | 1 = 1, done?: () => void): void {
  let g = growing.get(el);
  if (g) {
    // 掉头：位置和速度接着，瞄准点从此刻出发。
    g.h.release(g.h.v);
    g.goal = goal;
    g.done = done;
  } else {
    const from = el.hidden ? 0 : goal ? 0 : el.getBoundingClientRect().height;
    el.hidden = false;
    g = { h: new Spring(from), goal, done };
    growing.set(el, g);
    el.style.overflow = "clip";
    el.style.height = `${from}px`;
  }
  run(tick);
}
