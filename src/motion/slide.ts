// 换栏目时整页横着挪：两页像同一条带子，按顶栏的顺序挪一小段（feel.ts 的 SIDE）。去右边的栏目，新的一页从右边
// 挪进来、旧的往左让开；回去倒过来，走的是同一条路。
//
// 每一页（main）一根弹簧，和别的空间移动同一个手感，从静止起步：起步慢、中间快、快到了减速。换页时只改目标：
// 半路掉头，从此刻的位置和速度接着走，瞄准点从此刻出发（不留「还想往原处去」的那股劲）。两页同时改目标、
// 同一个手感，所以始终隔着同样远，看着还是一条带子。

import { boost, feel } from "./feel.ts";
import { run, type Tick } from "./loop.ts";
import { Spring } from "./spring.ts";

interface Slide {
  s: Spring;
  goal: number;
  tick: Tick;
}

const slides = new WeakMap<HTMLElement, Slide>();

/** 这一页此刻横着挪了多少（像素）。 */
export function shiftOf(main: HTMLElement): number {
  return slides.get(main)?.s.x ?? 0;
}

/**
 * 让这一页横着挪到 `goal`。正在挪的从此刻的位置和速度接着走；没在挪的从 `from` 静止起步。
 * 挪回 0 并且停住以后拿掉 translate，不留痕迹。
 */
export function slideTo(main: HTMLElement, goal: number, from = 0): void {
  const had = slides.get(main);
  if (had) {
    if (had.goal !== goal) had.s.release(had.s.v);
    had.goal = goal;
    run(had.tick);
    return;
  }
  if (goal === from) return;
  const s = new Spring(from);
  const sl: Slide = {
    s,
    goal,
    tick: (dt) => {
      const f = feel();
      s.step(sl.goal, f.move * boost(), dt, { aim: f.aim / boost() });
      if (s.settled(sl.goal, 0.05)) {
        s.hold(sl.goal);
        if (sl.goal === 0) {
          main.style.removeProperty("translate");
          slides.delete(main);
          return false;
        }
        paint(main, s.x);
        return false;
      }
      paint(main, s.x);
      return true;
    },
  };
  slides.set(main, sl);
  paint(main, from);
  run(sl.tick);
}

function paint(main: HTMLElement, x: number): void {
  main.style.translate = `${x.toFixed(2)}px 0`;
}
