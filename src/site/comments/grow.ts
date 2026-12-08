// 新出来的一条（刚发的评论、打开的回复框）从 0 高长到自己的高：框每一帧真的变高，下面的东西被它推着走、
// 速度和它的下沿一样（和折叠块一个说法，src/site/fold.ts）。里面的字不动，动的是能看见的范围。
// 半路又要收（回复框点了取消）：从此刻的高度和速度掉头。
// 读者在这里直接引起的（点开的回复框、在这里发出去的那一条）：长完会超出屏幕的那一截，把视角往上抬那么多
// （src/motion/raise.ts）。别处发的、这里补上的那一条不挤：读者的眼睛在别处（浮层、那一句话上），挤了就把他
// 正看着的东西挪走了。
//
// 长的东西自己上下不能有内边距、边框：高设成 0 也还剩那一截，新的一条第一帧就冒出来（一条评论原来上下各 12、顶上一条线，
// 冒出 25 像素，停十来帧才开始长）。要留白、分隔线，画在里面（comments.css 里 .cm-item、.comments-thread 的 ::before、::after）。
// 不改用「全高 + clip-path 裁 + 负外边距」：被裁掉的那一截照样算进滚动范围，浮层里会冒出一根滚动条、评论跟着重新折行。

import { boost, feel } from "../../motion/feel.ts";
import { run } from "../../motion/loop.ts";
import { Raise } from "../../motion/raise.ts";
import { Spring } from "../../motion/spring.ts";

/**
 * 长出屏幕的那一截把视角往上抬（src/motion/raise.ts）；keep：挤的时候要留在屏幕里的那一块（默认是长的东西自己）；
 * stick：读到底时贴着底，长出来的整截都往上挤（文末的评论框）。
 */
export interface Lift {
  keep?: HTMLElement;
  stick?: boolean;
}

interface Growing {
  h: Spring;
  goal: 0 | 1;
  done?: () => void;
  lift?: Lift;
  /** 这一程滚动跟不跟、跟几成。 */
  raise: Raise | null;
}

const growing = new Map<HTMLElement, Growing>();

const raiseFor = (el: HTMLElement, from: number, to: number, lift?: Lift) => (lift ? new Raise(el, from, to, lift.keep, lift.stick) : null);

const tick = (dt: number): boolean => {
  const f = feel();
  for (const [el, g] of growing) {
    if (!el.isConnected) {
      g.raise?.done();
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
      g.raise?.at(el.getBoundingClientRect().height);
      g.raise?.done();
      g.done?.();
    } else {
      const h = Math.max(0, g.h.x);
      el.style.height = `${h.toFixed(2)}px`;
      g.raise?.at(h);
    }
  }
  return growing.size > 0;
};

/** el 正在长或者收。 */
export const isGrowing = (el: HTMLElement): boolean => growing.has(el);

/** el 从现在的高度长到自己的高（goal 1）或收到 0 再藏起来（goal 0）。done：到了以后。lift：见 Lift，不给就不挤。 */
export function grow(el: HTMLElement, goal: 0 | 1 = 1, done?: () => void, lift?: Lift): void {
  let g = growing.get(el);
  if (g) {
    // 掉头：位置和速度接着，瞄准点从此刻出发。滚动还在跟着的，是同一程，接着按原来那几成走（原路回去）。
    g.h.release(g.h.v);
    g.goal = goal;
    g.done = done;
    g.lift = lift;
    if (!g.raise?.following()) {
      g.raise?.done();
      g.raise = raiseFor(el, Math.max(0, g.h.x), goal ? el.scrollHeight : 0, lift);
    } else g.raise.retarget(goal ? el.scrollHeight : 0);
  } else {
    const from = el.hidden ? 0 : goal ? 0 : el.getBoundingClientRect().height;
    el.hidden = false;
    el.style.overflow = "clip";
    el.style.height = `${from}px`;
    g = { h: new Spring(from), goal, done, lift, raise: raiseFor(el, from, goal ? el.scrollHeight : 0, lift) };
    growing.set(el, g);
  }
  run(tick);
}
