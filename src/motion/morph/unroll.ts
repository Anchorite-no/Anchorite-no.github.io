// 卷开正文的进度和标题同一个手感。

import { flyAim, flyFreq, moveAim, moveFreq, ROUTE, UNROLL } from "../feel.ts";
import { run, since } from "../loop.ts";
import { Spring } from "../spring.ts";

/** 一页里要卷开的东西：进度 p（0 是全卷着，1 是全展开）是一根弹簧，和标题同一个手感。 */
interface Roll {
  p: Spring;
  goal: number;
  /** 跟着慢半拍的标题（瞄准点多 ROUTE.lag）。 */
  lagged: boolean;
  els: HTMLElement[];
  /**
   * 整块一起出来的（data-unroll="whole"，文章左边的轴）：不是一截一截从上往下露，而是整块一起浮上来
   * （淡入、从下面 ROUTE.rise 升上来），轴从头到尾是一个东西。它和正文同时出来，只是晚出发一点、慢一点：
   * 进度 q 追着正文的进度 p 走（同一个手感）。刚点进来是要读，回列表、跳到哪一节都不急。卷回去时直接回 0，和正文一起走。
   */
  whole: HTMLElement[];
  q: Spring;
  /** 这一程从静止起步的那一刻，第一帧用过就拿掉（同 Mover.born）。 */
  born?: number;
}

const rolls = new WeakMap<HTMLElement, Roll>();
const rolling = new Set<HTMLElement>();

/**
 * 卷开那条边在哪（像素，从这块的顶上量）：从这块在屏幕上看得见的那一段的上沿起（这块的顶在屏幕上面时，
 * 就是屏幕的顶），往下进度 `p` 乘上要卷开的高度（看得见的那一段，加上软边）。页面已经滚到一半时（前进到
 * 文章中间）也是从屏幕顶上往下卷，不会整个卷开过程都在屏幕外面、最后一下全冒出来。纯函数，测试用。
 */
export function rollEdge(p: number, top: number, height: number, viewport: number, soft: number): number {
  const from = Math.min(Math.max(0, -top), height);
  const reach = Math.max(0, Math.min(height - from, viewport - Math.max(top, 0))) + soft;
  return from + Math.min(Math.max(p, 0), 1) * reach;
}

/** 按进度画：卷开的边以上看得见，往下 soft 像素渐隐。全展开了就把遮罩拿掉。 */
function paintRoll(r: Roll): void {
  paintEls(r.els, r.p, r.goal);
  const done = r.goal === 1 && r.q.settled(1, 0.001);
  const q = Math.min(Math.max(r.q.x, 0), 1);
  for (const el of r.whole) {
    if (done) {
      el.style.removeProperty("opacity");
      el.style.removeProperty("translate");
      continue;
    }
    el.style.opacity = q.toFixed(3);
    el.style.translate = `0 ${(ROUTE.rise * (1 - q)).toFixed(2)}px`;
  }
}

function paintEls(els: HTMLElement[], p: Spring, goal: number): void {
  const open = goal === 1 && p.settled(1, 0.001);
  for (const el of els) {
    if (open) {
      el.style.removeProperty("mask-image");
      el.style.removeProperty("-webkit-mask-image");
      continue;
    }
    const top = el.getBoundingClientRect().top;
    const edge = rollEdge(p.x, top, el.offsetHeight, innerHeight, UNROLL.soft);
    const m = `linear-gradient(to bottom, #000 ${Math.max(0, edge - UNROLL.soft).toFixed(1)}px, transparent ${edge.toFixed(1)}px)`;
    el.style.setProperty("mask-image", m);
    el.style.setProperty("-webkit-mask-image", m);
  }
}

const rollTick = (dt: number): boolean => {
  for (const main of rolling) {
    const r = rolls.get(main);
    if (!r || !main.isConnected) {
      rolling.delete(main);
      continue;
    }
    // 正文的进度和标题同一个手感（FLY）；轴的进度 q 追着它走，追的这一下用全站平常的手感，只晚一点、慢一点。
    const d = r.born === undefined ? dt : since(r.born, dt);
    r.born = undefined;
    r.p.step(r.goal, flyFreq(), d, flyAim(r.lagged));
    r.q.step(r.goal === 1 ? r.p.x : 0, moveFreq(), d, moveAim());
    paintRoll(r);
    if (r.p.settled(r.goal, 0.001) && r.q.settled(r.goal, 0.001)) rolling.delete(main);
  }
  return rolling.size > 0;
};

/**
 * 这一页里标了 data-unroll 的东西卷向 `goal`（1 展开、0 卷回去）。第一次从全卷着起步（不出手，起步慢、中间快、
 * 快到了减速，和标题一样）；正在卷的半路被接手，从此刻的进度和速度掉头，瞄准点从此刻出发。当场先画一遍，
 * 不让新页面先露出全文再被盖上。
 */
export function roll(main: HTMLElement, goal: number, lagged: boolean): void {
  let r = rolls.get(main);
  // 不在卷的（新的一页、早卷完了停着的）是从静止起步：记下这一刻（见 Mover.born）。
  const born = rolling.has(main) ? undefined : performance.now();
  if (!r) {
    const all = [...main.querySelectorAll<HTMLElement>("[data-unroll]")];
    if (!all.length) return;
    const whole = all.filter((el) => el.dataset.unroll === "whole");
    const els = all.filter((el) => !whole.includes(el));
    r = { p: new Spring(1 - goal), goal, lagged, els, whole, q: new Spring(1 - goal) };
    rolls.set(main, r);
  } else {
    r.p.release(r.p.v);
    r.q.release(r.q.v);
    r.goal = goal;
    r.lagged = lagged;
  }
  r.born = born;
  paintRoll(r);
  rolling.add(main);
  run(rollTick);
}
