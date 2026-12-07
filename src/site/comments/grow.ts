// 新出来的一条（刚发的评论、打开的回复框）从 0 高长到自己的高：框每一帧真的变高，下面的东西被它推着走、
// 速度和它的下沿一样（和折叠块一个说法，src/site/fold.ts）。里面的字不动，动的是能看见的范围。
// 半路又要收（回复框点了取消）：从此刻的高度和速度掉头。
// 读者在这里直接引起的（点开的回复框、在这里发出去的那一条），读到底了再长：页面的底贴着屏幕的底，上面的东西被它
// 往上挤（src/motion/raise.ts）。别处发的、这里补上的那一条不挤：读者的眼睛在别处（浮层、那一句话上），挤了就把他
// 正看着的东西挪走了。
//
// 框自己不改高：看得见的那一截用 clip-path 从下面裁，下面的东西用负的下外边距拉上来。改 height 的话，带上下内边距、
// 分隔线的（一条评论上下各 12、顶上一条线）高设成 0 也还剩 25 像素：新的一条第一帧就冒出一截，停十来帧（弹簧的高还没
// 超过内边距）才开始长。长的东西自己的下外边距要是正的，和下面那个的上外边距合并时会多算一点：现在长的都没有。

import { boost, feel } from "../../motion/feel.ts";
import { run } from "../../motion/loop.ts";
import { Raise } from "../../motion/raise.ts";
import { Spring } from "../../motion/spring.ts";

/** 读到底了跟着往上挤；keep：挤的时候要留在屏幕里的那一块（默认是长的东西自己）。 */
export interface Lift {
  keep?: HTMLElement;
}

interface Growing {
  h: Spring;
  /** 原来的下外边距（拉上来的那一截加在它上面）。 */
  mb: number;
  goal: 0 | 1;
  done?: () => void;
  lift?: Lift;
  /** 这一程滚动跟不跟、跟几成。 */
  raise: Raise | null;
}

const growing = new Map<HTMLElement, Growing>();

const raiseFor = (el: HTMLElement, from: number, to: number, lift?: Lift) => (lift ? new Raise(el, from, to, lift.keep) : null);

/**
 * 只露出上面 h 那么高，下面的东西跟着它的下沿。裁切写成相对全高的（100% − h）：这一帧里面的东西又变高了（回复框
 * 刚长出来就拿焦点、写的框跟着撑开），露出来的照样正好是 h，不会多露一截。拉上来的那一截按此刻的全高算
 * （offsetHeight，排版里的，不受框外面缩放的影响），每帧重算。
 */
const show = (el: HTMLElement, g: Growing, h: number) => {
  el.style.clipPath = `inset(0 0 max(0px, calc(100% - ${h.toFixed(2)}px)) 0)`;
  el.style.marginBottom = `${(g.mb - Math.max(0, el.offsetHeight - h)).toFixed(2)}px`;
};

const unshow = (el: HTMLElement) => {
  el.style.removeProperty("clip-path");
  el.style.removeProperty("margin-bottom");
};

const tick = (dt: number): boolean => {
  const f = feel();
  for (const [el, g] of growing) {
    if (!el.isConnected) {
      g.raise?.done();
      growing.delete(el);
      continue;
    }
    const to = g.goal ? el.offsetHeight : 0;
    g.h.step(to, f.move * boost(), dt, { aim: f.aim / boost() });
    if (g.h.settled(to, 0.3)) {
      growing.delete(el);
      unshow(el);
      if (!g.goal) el.hidden = true;
      g.raise?.at(el.getBoundingClientRect().height);
      g.raise?.done();
      g.done?.();
    } else {
      const h = Math.max(0, g.h.x);
      show(el, g, h);
      g.raise?.at(h);
    }
  }
  return growing.size > 0;
};

/** el 正在长或者收。 */
export const isGrowing = (el: HTMLElement): boolean => growing.has(el);

/**
 * el 此刻露出来多高、占了多高（和 getBoundingClientRect 一样带着外面的缩放）。正在长、收的框自己是全高、被裁着，
 * 量它的 getBoundingClientRect 得到的是全高，不是排版里占的那一截。
 */
export const shownHeight = (el: HTMLElement): number => {
  if (el.hidden) return 0;
  const r = el.getBoundingClientRect().height;
  const g = growing.get(el);
  if (!g) return r;
  const full = el.offsetHeight;
  return full ? Math.max(0, g.h.x) * (r / full) : 0;
};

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
      g.raise = raiseFor(el, Math.max(0, g.h.x), goal ? el.offsetHeight : 0, lift);
    }
  } else {
    const from = el.hidden ? 0 : goal ? 0 : el.offsetHeight;
    el.hidden = false;
    const mb = parseFloat(getComputedStyle(el).marginBottom) || 0;
    g = { h: new Spring(from), mb, goal, done, lift, raise: raiseFor(el, from, goal ? el.offsetHeight : 0, lift) };
    growing.set(el, g);
    // 同一帧就裁好（新的一条刚插进来，不能先露一帧全高）。
    show(el, g, from);
  }
  run(tick);
}
