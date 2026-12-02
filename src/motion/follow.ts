// 跟着一个兄弟：一块底色（悬停高亮、选中高亮）滑到目标元素的位置和大小。
// 换目标时从此刻的位置和速度接着走；指针离开时原地淡掉，不飞回某个默认位置。

import { feel } from "./feel.ts";
import { run } from "./loop.ts";
import { Spring } from "./spring.ts";

export interface FollowOptions {
  /** 离开时原地淡掉（悬停高亮）；不给就一直显示（选中高亮）。 */
  fade?: boolean;
  /** 时间轴压短几倍（悬停跟手），每帧问一次。 */
  pace?: (dt: number) => number;
}

export class Follower {
  private el: HTMLElement;
  private opts: FollowOptions;
  private x = new Spring();
  private y = new Spring();
  private w = new Spring();
  private h = new Spring();
  private o = new Spring(0);
  /** 要不要显示（悬停高亮离开时是 null）。 */
  private target: HTMLElement | null = null;
  /** 位置追的是谁：离开以后接着往原来的目标走完，边走边淡，不在半路急停。 */
  private goal: HTMLElement | null = null;

  /** `el` 绝对定位在 `host` 里，`host` 是目标元素的 offsetParent。 */
  constructor(el: HTMLElement, host: HTMLElement, opts: FollowOptions = {}) {
    this.el = el;
    this.opts = opts;
    new ResizeObserver(() => run(this.tick)).observe(host);
  }

  /** 一开始就在那儿（初始化，不是动画）。 */
  place(target: HTMLElement): void {
    this.target = target;
    this.goal = target;
    const [x, y, w, h] = rect(target);
    this.x.hold(x);
    this.y.hold(y);
    this.w.hold(w);
    this.h.hold(h);
    this.o.hold(1);
    this.render();
  }

  /** 跟到 `target`；`null` 是原地淡掉。 */
  to(target: HTMLElement | null): void {
    // 看不见的时候直接就位：看不见的移动不算跳。看得见的一律滑过去。
    if (target && this.opts.fade && this.o.x < 0.02) {
      const [x, y, w, h] = rect(target);
      this.x.hold(x);
      this.y.hold(y);
      this.w.hold(w);
      this.h.hold(h);
    }
    this.target = target;
    if (target) this.goal = target;
    run(this.tick);
  }

  private tick = (dt: number): boolean => {
    const f = feel();
    const pace = this.opts.pace?.(dt) ?? 1;
    const o = { aim: f.aim, pace };
    let done = true;
    if (this.goal) {
      const r = rect(this.goal);
      const springs = [this.x, this.y, this.w, this.h];
      springs.forEach((s, i) => {
        s.step(r[i], f.move, dt, o);
        done &&= s.settled(r[i], 0.05);
      });
    }
    if (this.opts.fade) {
      const goal = this.target ? 1 : 0;
      this.o.step(goal, f.calm, dt, o);
      done &&= this.o.settled(goal, 0.002);
    }
    this.render();
    return !done;
  };

  private render(): void {
    const s = this.el.style;
    s.translate = `${this.x.x.toFixed(2)}px ${this.y.x.toFixed(2)}px`;
    s.width = `${Math.max(this.w.x, 0).toFixed(2)}px`;
    s.height = `${Math.max(this.h.x, 0).toFixed(2)}px`;
    if (this.opts.fade) s.opacity = String(Math.min(Math.max(this.o.x, 0), 1));
  }
}

function rect(el: HTMLElement): [number, number, number, number] {
  return [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight];
}
