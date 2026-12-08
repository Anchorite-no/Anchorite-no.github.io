// 实验室里拖得动的方块（甩出去的方块、锁住的方块）共用的抓起、跟手、松手：一比一跟手，越界的部分打橡皮筋；
// 抓住正在动的它时换回手应当在的位置，不跳；松手时手的速度乘上橡皮筋的斜率交给弹簧。

import { feel } from "../motion/feel.ts";
import { stop, type Tick } from "../motion/loop.ts";
import { band, bandRate, unband } from "../motion/rubber.ts";
import type { Spring } from "../motion/spring.ts";
import { VelocityTracker } from "../motion/velocity.ts";
import { coalesced } from "./dom.ts";

/** 键盘推到边上、推不动时朝墙踢一脚的方向。 */
export const PUSH: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** 一根轴（0 横、1 竖）上一比一跟手的区间和橡皮筋能拉的空间：`[min, max, d]`，就是 band 的那几个参数。 */
export type Limits = (axis: 0 | 1) => [number, number, number];

export interface Grip {
  /** 手正拿着它。 */
  held(): boolean;
  /** 在时刻 `t`（秒）把手此刻的位置记一笔：拖着时手停住了也要每帧记，速度才会回到 0。 */
  sample(t: number): void;
  /** 手此刻的速度换成它的速度：在橡皮筋里，手走一点它只走斜率那么多。 */
  velocity(): [number, number];
}

export interface GripHooks {
  /** 它自己的帧循环：抓住时停掉。 */
  tick: Tick;
  /** 把弹簧此刻的位置画出来。 */
  render: () => void;
  /** 抓住以后（已经拿起来了）。 */
  grab?: () => void;
  /** 松手以后（速度已经交给弹簧、已经放下了），`v` 是交出去的速度。 */
  drop: (v: [number, number]) => void;
}

/** 让 `tile` 能用指针拖：位置由 `sx`、`sy` 两根弹簧画。 */
export function grip(tile: HTMLElement, sx: Spring, sy: Spring, limits: Limits, on: GripHooks): Grip {
  const hand = new VelocityTracker();
  let dragging = -1;
  let raw = [0, 0];
  let off = [0, 0];

  const velocity = (): [number, number] => {
    const [vx, vy] = hand.velocity();
    const c = feel().rubber;
    return [vx * bandRate(raw[0], ...limits(0), c), vy * bandRate(raw[1], ...limits(1), c)];
  };

  tile.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    e.preventDefault();
    tile.setPointerCapture(e.pointerId);
    dragging = e.pointerId;
    stop(on.tick);
    // 抓住的那一刻它在哪就在哪：在橡皮筋里的话，换回手应当在的位置。
    const c = feel().rubber;
    raw = [unband(sx.x, ...limits(0), c), unband(sy.x, ...limits(1), c)];
    off = [e.clientX - raw[0], e.clientY - raw[1]];
    sx.hold(sx.x);
    sy.hold(sy.x);
    hand.reset();
    hand.add(e.timeStamp / 1000, raw[0], raw[1]);
    tile.dataset.lifted = "";
    on.grab?.();
  });

  tile.addEventListener("pointermove", (e) => {
    if (e.pointerId !== dragging) return;
    const c = feel().rubber;
    for (const m of coalesced(e)) {
      raw = [m.clientX - off[0], m.clientY - off[1]];
      hand.add(m.timeStamp / 1000, raw[0], raw[1]);
    }
    sx.hold(band(raw[0], ...limits(0), c));
    sy.hold(band(raw[1], ...limits(1), c));
    on.render();
  });

  const drop = (e: PointerEvent) => {
    if (e.pointerId !== dragging) return;
    dragging = -1;
    hand.add(e.timeStamp / 1000, raw[0], raw[1]);
    const v = velocity();
    sx.release(v[0]);
    sy.release(v[1]);
    delete tile.dataset.lifted;
    on.drop(v);
  };
  tile.addEventListener("pointerup", drop);
  tile.addEventListener("pointercancel", drop);

  return {
    held: () => dragging >= 0,
    sample: (t) => hand.add(t, raw[0], raw[1]),
    velocity,
  };
}
